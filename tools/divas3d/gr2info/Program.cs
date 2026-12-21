// gr2info: corbes d'animació d'un GR2 de BG3, llegides amb LSLib, per al pipeline (build_rig.py).
//   gr2info.exe <in.GR2> <out.json>
//   gr2info.exe --batch <llista.txt>      (una línia per fitxer: "<in.GR2>\t<out.json>")
// Escriu, de la primera animació: duration (Animation.Duration), timeStep, oversampling, i per os
// (nom de la pista) i camí (rotation / translation / scale): format de la corba, grau, knots i controls
// (quaternions x,y,z,w; vectors x,y,z; aplanats). L'export a glTF de LSLib escriu aquests controls com
// si fossin claus: build_anims.mjs els torna a convertir en la corba (src/lib/three/grannyCurve.mjs).
using System; using System.Collections.Generic; using System.IO; using System.Linq; using System.Text.Json;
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

  static int Main(string[] args) {
    var jobs = new List<(string, string)>();
    if (args.Length == 2 && args[0] == "--batch")
      foreach (var l in File.ReadAllLines(args[1])) { var p = l.Split('\t'); if (p.Length == 2) jobs.Add((p[0], p[1])); }
    else if (args.Length == 2) jobs.Add((args[0], args[1]));
    else { Console.Error.WriteLine("ús: gr2info <in.GR2> <out.json> | --batch <llista>"); return 2; }
    int bad = 0;
    foreach (var (s, d) in jobs) {
      try { One(s, d); } catch (Exception e) { bad++; Console.Error.WriteLine($"{s}: {e.Message}"); }
    }
    Console.WriteLine($"gr2info: {jobs.Count - bad}/{jobs.Count}");
    return bad > 0 ? 1 : 0;
  }
}
