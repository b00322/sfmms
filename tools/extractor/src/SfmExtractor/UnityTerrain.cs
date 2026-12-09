using System.Numerics;
using AssetsTools.NET;
using AssetsTools.NET.Extra;

namespace SfmExtractor;

internal sealed partial class UnityScene
{
    private sealed record TerrainLayer(UnityMaterials.Image? Diffuse, Vector2 TileSize, Vector2 TileOffset);
    private sealed record TreePart(string Name, Geometry Geometry, Matrix4x4 Local, Surface[] Materials);
    private readonly Dictionary<(AssetsFileInstance, long), Surface> terrainSurfaces = [];
    private readonly Dictionary<(AssetsFileInstance, long), List<TreePart>> treeParts = [];
    private readonly Dictionary<Surface, Surface> treeMaterials = new(ReferenceEqualityComparer.Instance);

    private static List<AssetTypeValueField> Items(AssetTypeValueField field) => field.IsDummy || field["Array"].IsDummy ? [] : field["Array"].Children;

    private void RenderTerrain(AssetsFileInstance file, AssetTypeValueField pointer, string name, Matrix4x4 world)
    {
        if (assets.Resolve(file, pointer) is not { } asset || ReadTerrain(file, pointer) is not { } terrain) return;
        var data = assets.Read(asset.File, asset.Info);
        var scale = UnityGeometry.Vector(data["m_Heightmap"]["m_Scale"]);
        var extent = data["m_Heightmap"]["m_Resolution"].AsInt - 1;
        var size = new Vector3(scale.X * extent, scale.Y, scale.Z * extent);
        var key = (asset.File, asset.Info.PathId);
        if (!terrainSurfaces.TryGetValue(key, out var surface))
        {
            var baked = BakeTerrain(asset.File, data["m_SplatDatabase"], size);
            terrainSurfaces.Add(key, surface = baked is null ? TerrainSurface : new("Terrain baked albedo", [1, 1, 1, 1], Png: baked));
        }
        if (scene.Add(name, terrain, world, _ => surface, new { terrain = true })) TerrainCount++;

        var details = data["m_DetailDatabase"];
        if (details.IsDummy) return;
        var prototypes = Items(details["m_TreePrototypes"]);
        var instances = Items(details["m_TreeInstances"]);
        if (instances.Count == 0) instances = Items(data["m_TreeInstances"]);
        for (var index = 0; index < instances.Count; index++)
        {
            var instance = instances[index];
            var prototype = instance["index"].IsDummy ? instance["prototypeIndex"] : instance["index"];
            if (prototype.IsDummy || (uint)prototype.AsInt >= prototypes.Count) continue;
            var prefab = prototypes[prototype.AsInt]["prefab"];
            if (assets.Resolve(asset.File, prefab) is not { } tree) continue;
            var treeKey = (tree.File, tree.Info.PathId);
            if (!treeParts.TryGetValue(treeKey, out var parts)) treeParts.Add(treeKey, parts = ReadTree(tree.File, tree.Info));
            var width = instance["widthScale"].AsFloat;
            var height = instance["heightScale"].AsFloat;
            var angle = instance["rotation"].IsDummy ? 0 : instance["rotation"].AsFloat;
            var location = UnityGeometry.Vector(instance["position"]) * size;
            var transform = Matrix4x4.CreateScale(width, height, width) * Matrix4x4.CreateRotationY(angle) *
                Matrix4x4.CreateTranslation(location) * world;
            foreach (var part in parts)
                scene.Add(part.Name, part.Geometry, part.Local * transform,
                    slot => part.Materials[Math.Min(slot, part.Materials.Length - 1)], new { terrainTree = name + ":" + index });
        }
    }

    private List<TreePart> ReadTree(AssetsFileInstance file, AssetFileInfo root)
    {
        var renderers = new List<(AssetsFileInstance File, AssetFileInfo Renderer, string Name, Geometry Geometry, Matrix4x4 Local)>();
        var top = new HashSet<(AssetsFileInstance, long)>();
        var lower = new HashSet<(AssetsFileInstance, long)>();
        var visited = new HashSet<(AssetsFileInstance, long)>();
        void Visit(AssetsFileInstance owner, AssetFileInfo info, Matrix4x4 parent)
        {
            if (!visited.Add((owner, info.PathId))) return;
            var gameObject = assets.Read(owner, info);
            if (!gameObject["m_IsActive"].AsBool) return;
            var components = Items(gameObject["m_Component"]).Select(item => assets.Resolve(owner, item["component"]))
                .Where(item => item.HasValue).Select(item => item!.Value).ToArray();
            var transform = components.FirstOrDefault(item => item.Info.TypeId == (int)AssetClassID.Transform);
            if (transform.Info is null) return;
            var field = assets.Read(transform.File, transform.Info);
            var rotation = field["m_LocalRotation"];
            var quaternion = new Quaternion(rotation["x"].AsFloat, rotation["y"].AsFloat, rotation["z"].AsFloat, rotation["w"].AsFloat);
            var local = Matrix4x4.CreateScale(UnityGeometry.Vector(field["m_LocalScale"])) * Matrix4x4.CreateFromQuaternion(quaternion) *
                Matrix4x4.CreateTranslation(UnityGeometry.Vector(field["m_LocalPosition"])) * parent;
            var filter = components.FirstOrDefault(item => item.Info.TypeId == (int)AssetClassID.MeshFilter);
            if (filter.Info is not null && ReadMesh(filter.File, assets.Read(filter.File, filter.Info)["m_Mesh"]) is { } geometry)
                foreach (var renderer in components.Where(item => item.Info.TypeId == (int)AssetClassID.MeshRenderer))
                    if (Enabled(assets.Read(renderer.File, renderer.Info)))
                        renderers.Add((renderer.File, renderer.Info, gameObject["m_Name"].AsString, geometry, local));
            foreach (var group in components.Where(item => item.Info.TypeId == (int)AssetClassID.LODGroup))
            {
                var lod = assets.Read(group.File, group.Info);
                if (!Enabled(lod)) continue;
                var levels = Items(lod["m_LODs"]);
                for (var index = 0; index < levels.Count; index++)
                foreach (var item in Items(levels[index]["renderers"]))
                    if (assets.Resolve(group.File, item["renderer"]) is { } renderer)
                        (index == 0 ? top : lower).Add((renderer.File, renderer.Info.PathId));
            }
            foreach (var child in Items(field["m_Children"]))
                if (assets.Resolve(transform.File, child) is { } link &&
                    assets.Resolve(link.File, assets.Read(link.File, link.Info)["m_GameObject"]) is { } descendant)
                    Visit(descendant.File, descendant.Info, local);
        }
        Visit(file, root, Matrix4x4.Identity);
        lower.ExceptWith(top);
        return renderers.Where(item => !lower.Contains((item.File, item.Renderer.PathId))).Select(item =>
        {
            var slots = Items(assets.Read(item.File, item.Renderer)["m_Materials"]);
            var surfaces = slots.Select(slot => TreeSurface(materials.Read(item.File, slot))).ToArray();
            return new TreePart(item.Name, item.Geometry, item.Local, surfaces.Length > 0 ? surfaces : [UnityMaterials.Default]);
        }).ToList();
    }

    private Surface TreeSurface(Surface surface)
    {
        if (surface.AlphaMode != "MASK" && !Contains(surface.Name, "leaf", "leaves", "foliage")) return surface;
        if (!treeMaterials.TryGetValue(surface, out var result))
            treeMaterials.Add(surface, result = surface with { AlphaMode = "MASK", DoubleSided = true });
        return result;
    }

    private byte[]? BakeTerrain(AssetsFileInstance file, AssetTypeValueField splat, Vector3 size)
    {
        if (splat.IsDummy) return null;
        var layers = new List<TerrainLayer>();
        foreach (var pointer in Items(splat["m_TerrainLayers"]))
        {
            if (assets.Resolve(file, pointer) is not { } layer)
            {
                layers.Add(new(null, Vector2.One, Vector2.Zero));
                continue;
            }
            var field = assets.Read(layer.File, layer.Info);
            layers.Add(new(materials.Decode(layer.File, field["m_DiffuseTexture"]),
                UnityMaterials.Vector(field["m_TileSize"], Vector2.One), UnityMaterials.Vector(field["m_TileOffset"], Vector2.Zero)));
        }
        if (layers.Count == 0)
            foreach (var layer in Items(splat["m_Splats"]))
                layers.Add(new(materials.Decode(file, layer["texture"]), UnityMaterials.Vector(layer["tileSize"], Vector2.One),
                    UnityMaterials.Vector(layer["tileOffset"], Vector2.Zero)));
        if (!layers.Any(layer => layer.Diffuse is not null)) return null;
        var alpha = splat["m_AlphamapTextures"];
        if (alpha.IsDummy) alpha = splat["m_AlphaTextures"];
        var maps = Items(alpha).Select(pointer => materials.Decode(file, pointer)).ToArray();
        if (layers.Count > 1 && !maps.Any(map => map is not null))
        {
            warnings.Add("Terrain alphamaps unavailable; no multilayer albedo was baked.");
            return null;
        }
        return Bake(layers, maps, size);
    }

    private static byte[] Bake(List<TerrainLayer> layers, UnityMaterials.Image?[] maps, Vector3 size)
    {
        const int resolution = 1024;
        var pixels = new byte[resolution * resolution * 4];
        for (var row = 0; row < resolution; row++)
        for (var column = 0; column < resolution; column++)
        {
            var coord = new Vector2((column + 0.5f) / resolution, (row + 0.5f) / resolution);
            var color = Vector3.Zero;
            var total = 0f;
            for (var index = 0; index < layers.Count; index++)
            {
                var layer = layers[index];
                var map = index / 4 < maps.Length ? maps[index / 4] : null;
                var weight = map is null ? (layers.Count == 1 ? 1 : 0) : Sample(map, coord, index % 4, false) / 255;
                if (weight <= 0) continue;
                var tile = Vector2.Max(Vector2.Abs(layer.TileSize), new(0.001f));
                var coordinates = (coord * new Vector2(size.X, size.Z) + layer.TileOffset) / tile;
                var tint = layer.Diffuse is { } image ? new Vector3(Sample(image, coordinates, 0, true),
                    Sample(image, coordinates, 1, true), Sample(image, coordinates, 2, true)) : new(110, 122, 87);
                color += tint * weight;
                total += weight;
            }
            color = total > 0 ? color / total : new(110, 122, 87);
            var pixel = (row * resolution + column) * 4;
            pixels[pixel] = (byte)Math.Clamp(color.X, 0, 255);
            pixels[pixel + 1] = (byte)Math.Clamp(color.Y, 0, 255);
            pixels[pixel + 2] = (byte)Math.Clamp(color.Z, 0, 255);
            pixels[pixel + 3] = 255;
        }
        return UnityMaterials.EncodePng(pixels, resolution, resolution, resolution);
    }

    private static float Sample(UnityMaterials.Image image, Vector2 coordinate, int channel, bool repeat)
    {
        var x = coordinate.X * image.Width - 0.5f;
        var y = coordinate.Y * image.Height - 0.5f;
        var left = (int)MathF.Floor(x);
        var bottom = (int)MathF.Floor(y);
        int Limit(int value, int size) => repeat ? ((value % size) + size) % size : Math.Clamp(value, 0, size - 1);
        byte Read(int column, int row) => image.Pixels[(Limit(row, image.Height) * image.Width + Limit(column, image.Width)) * 4 + channel];
        var fx = x - left;
        var fy = y - bottom;
        return (Read(left, bottom) * (1 - fx) + Read(left + 1, bottom) * fx) * (1 - fy) +
            (Read(left, bottom + 1) * (1 - fx) + Read(left + 1, bottom + 1) * fx) * fy;
    }
}
