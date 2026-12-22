// gr2info: corbes d'animació d'un GR2 de BG3, llegides amb LSLib, per al pipeline (build_rig.py).
//   gr2info.exe <in.GR2> <out.json>
//   gr2info.exe --batch <llista.txt>      (una línia per fitxer: "<in.GR2>\t<out.json>")
//   gr2info.exe --strip <in.GR2> <out.GR2> <regex d'ossos>
//     Treu les TransformTracks dels ossos que coincideixen amb la regex i desa el GR2 amb el mateix
//     VersionTag que l'original (build_rig.py: clips amb pistes d'ossos que l'esquelet base no té).
//   gr2info.exe --mesh <in.GR2> <out.json>
//     Vèrtexs de cada malla en l'ordre del GR2 (posició, color 0, ossos i pesos) i índexs dels triangles:
//     l'ordre que fan servir les dades de roba del joc (ClothProxyMapping.ClosestVertices). L'export a glTF/DAE
//     de LSLib el canvia (build_cloth.mjs).
// Escriu, de la primera animació: duration (Animation.Duration), timeStep, oversampling, i per os
// (nom de la pista) i camí (rotation / translation / scale): format de la corba, grau, knots i controls
// (quaternions x,y,z,w; vectors x,y,z; aplanats). L'export a glTF de LSLib escriu aquests controls com
// si fossin claus: build_anims.mjs els torna a convertir en la corba (src/lib/three/grannyCurve.mjs).
using System; using System.Collections.Generic; using System.IO; using System.Linq; using System.Text.Json; using System.Text.RegularExpressions;
using LSLib.Granny; using LSLib.Granny.Model; using LSLib.Granny.Model.CurveData;

static class P {
  static object Curve(AnimationCurve c, string kind) {
    if (c == null || c.CurveData == null) return null;
    var d = c.CurveData;
    var hdr = d.GetType().GetFields().FirstOrDefault(f => f.FieldType == typeof(CurveDataHeader))?.GetValue(d) as CurveDataHeader;
    var knots = d.GetKnots();
    List<float> ctrl = null;
    try {
      if (kind == "rotation") ctrl = d.GetQuaternions().SelectMany(q => new[] { q.X, q.Y, q.Z, q.W }).ToList();
      else if (kind == "translation") ctrl = d.GetPoints().SelectMany(p => new[] { p.X, p.Y, p.Z }).ToList();
    } catch (Exception) { ctrl = null; }
    return new { format = d.GetType().Name, degree = (int)(hdr?.Degree ?? 0), knots, controls = ctrl };
  }

  static void One(string src, string dst) {
    var root = GR2Utils.LoadModel(src);
    var a = root.Animations?.FirstOrDefault();
    if (a == null) { File.WriteAllText(dst, JsonSerializer.Serialize(new { file = src, error = "sense animació" })); return; }
    var tracks = new Dictionary<string, object>();
    foreach (var tg in a.TrackGroups) foreach (var t in tg.TransformTracks) {
      tracks[t.Name] = new Dictionary<string, object> {
        ["rotation"] = Curve(t.OrientationCurve, "rotation"),
        ["translation"] = Curve(t.PositionCurve, "translation"),
        ["scale"] = Curve(t.ScaleShearCurve, "scale"),
      };
    }
    File.WriteAllText(dst, JsonSerializer.Serialize(new { file = src, name = a.Name, duration = a.Duration, timeStep = a.TimeStep,
      oversampling = a.Oversampling, defaultLoopCount = a.DefaultLoopCount, flags = a.Flags, tracks }));
  }

  static int Strip(string src, string dst, string pattern) {
    var root = GR2Utils.LoadModel(src);
    var rx = new Regex(pattern);
    var groups = new HashSet<TrackGroup>(root.TrackGroups ?? new List<TrackGroup>());
    foreach (var a in root.Animations ?? new List<Animation>()) foreach (var tg in a.TrackGroups) groups.Add(tg);
    var gone = new List<string>();
    foreach (var tg in groups) {
      gone.AddRange(tg.TransformTracks.Where(t => rx.IsMatch(t.Name)).Select(t => t.Name));
      tg.TransformTracks.RemoveAll(t => rx.IsMatch(t.Name));
    }
    // mateix format que l'original: BG3 (64 bits, signatura alternativa) i la versió que portava el fitxer
    var opt = new ExporterOptions { InputPath = src, OutputPath = dst, OutputFormat = ExportFormat.GR2 };
    opt.LoadGameSettings(LSLib.LS.Enums.Game.BaldursGate3);
    if (root.GR2Tag != 0) opt.VersionTag = root.GR2Tag;
    GR2Utils.SaveModel(root, dst, new Exporter { Options = opt });
    Console.WriteLine($"gr2info --strip: {gone.Count} pistes tretes ({string.Join(", ", gone.Distinct())})");
    return gone.Count > 0 ? 0 : 3;
  }

  static int Meshes(string src, string dst) {
    var root = GR2Utils.LoadModel(src);
    var list = new List<object>();
    foreach (var m in root.Meshes ?? new List<Mesh>()) {
      var vs = m.PrimaryVertexData.Vertices;
      var desc = vs.Count > 0 ? vs[0].Format : null;
      list.Add(new {
        name = m.Name,
        count = vs.Count,
        pos = vs.SelectMany(v => new[] { v.Position.X, v.Position.Y, v.Position.Z }).ToArray(),
        col = desc != null && desc.ColorMaps > 0 ? vs.SelectMany(v => new[] { v.Color0.X, v.Color0.Y, v.Color0.Z, v.Color0.W }).ToArray() : null,
        bones = m.BoneBindings?.Select(b => b.BoneName).ToArray(),
        joints = desc != null && desc.HasBoneWeights ? vs.SelectMany(v => new[] { (int)v.BoneIndices.A, (int)v.BoneIndices.B, (int)v.BoneIndices.C, (int)v.BoneIndices.D }).ToArray() : null,
        weights = desc != null && desc.HasBoneWeights ? vs.SelectMany(v => new[] { (int)v.BoneWeights.A, (int)v.BoneWeights.B, (int)v.BoneWeights.C, (int)v.BoneWeights.D }).ToArray() : null,
        tris = m.PrimaryTopology.Indices?.Select(i => (int)i).ToArray() ?? m.PrimaryTopology.Indices16?.Select(i => (int)i).ToArray(),
      });
    }
    File.WriteAllText(dst, JsonSerializer.Serialize(new { file = src, meshes = list }));
    return 0;
  }

  static int Main(string[] args) {
    if (args.Length == 3 && args[0] == "--mesh") {
      try { return Meshes(args[1], args[2]); } catch (Exception e) { Console.Error.WriteLine($"{args[1]}: {e}"); return 1; }
    }
    if (args.Length == 4 && args[0] == "--strip") {
      try { return Strip(args[1], args[2], args[3]); } catch (Exception e) { Console.Error.WriteLine($"{args[1]}: {e.Message}"); return 1; }
    }
    var jobs = new List<(string, string)>();
    if (args.Length == 2 && args[0] == "--batch")
      foreach (var l in File.ReadAllLines(args[1])) { var p = l.Split('\t'); if (p.Length == 2) jobs.Add((p[0], p[1])); }
    else if (args.Length == 2) jobs.Add((args[0], args[1]));
    else { Console.Error.WriteLine("ús: gr2info <in.GR2> <out.json> | --batch <llista> | --strip <in.GR2> <out.GR2> <regex>"); return 2; }
    int bad = 0;
    foreach (var (s, d) in jobs) {
      try { One(s, d); } catch (Exception e) { bad++; Console.Error.WriteLine($"{s}: {e.Message}"); }
    }
    Console.WriteLine($"gr2info: {jobs.Count - bad}/{jobs.Count}");
    return bad > 0 ? 1 : 0;
  }
}
