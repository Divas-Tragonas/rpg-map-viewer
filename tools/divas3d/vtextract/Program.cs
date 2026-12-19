// vtextract <fitxer.gts> <dir sortida> <gtex1> [gtex2 ...]
// Fa el mateix que la pestanya «Virtual Textures» de ConverterApp (LSLib v1.20.4):
// per a cada capa, el primer nivell que es pot extreure, desat com <gtex>_<capa>.dds.
using System;
using System.IO;
using System.Linq;
using LSLib.VirtualTextures;

if (args.Length < 3) { Console.Error.WriteLine("ús: vtextract <gts> <outdir> <gtex...>"); return 2; }
var tileSet = new VirtualTileSet(args[0]);
var all = tileSet.FourCCMetadata.ExtractTextureMetadata();
Directory.CreateDirectory(args[1]);
var rc = 0;
foreach (var name in args.Skip(2))
{
    var tex = all.FirstOrDefault(t => t.Name == name);
    if (tex == null) { Console.WriteLine($"MISSING {name}"); rc = 1; continue; }
    for (var layer = 0; layer < tileSet.TileSetLayers.Length; layer++)
    {
        BC5Image img = null; var level = 0;
        do { img = tileSet.ExtractTexture(level, layer, tex); level++; }
        while (img == null && level < tileSet.TileSetLevels.Length);
        if (img == null) { Console.WriteLine($"NOLAYER {name} {layer}"); continue; }
        var outp = Path.Join(args[1], $"{name}_{layer}.dds");
        img.SaveDDS(outp);
        Console.WriteLine($"OK {outp} level={level - 1} {tex.Width}x{tex.Height}");
    }
    tileSet.ReleasePageFiles();
    GC.Collect();
}
return rc;
