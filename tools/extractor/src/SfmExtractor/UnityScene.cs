using System.Numerics;
using AssetsTools.NET;
using AssetsTools.NET.Extra;

namespace SfmExtractor;

internal sealed partial class UnityScene(UnityAssets assets, GlbWriter scene, GlbWriter colliders, List<string> warnings)
{
    private readonly UnityMaterials materials = new(assets, warnings);
    private readonly Dictionary<(AssetsFileInstance, long), Geometry?> meshes = [];
    private readonly Dictionary<(AssetsFileInstance, long), Geometry> terrains = [];
    private readonly Dictionary<(Geometry, int, int), Geometry> slices = [];
    private readonly Dictionary<float, Geometry> capsules = [];
    private static readonly Geometry UnitBox = UnityGeometry.Box(Vector3.One);
    private static readonly Geometry UnitSphere = UnityGeometry.Capsule(1, 2, 1);
    private readonly List<(string Name, Geometry Mesh, Matrix4x4 World, bool Explicit)> walls = [];
    private readonly List<Poi> pois = [];
    private readonly Dictionary<(AssetsFileInstance, long), string> scripts = [];
    private static readonly Surface TerrainSurface = new("Terrain", [0.43f, 0.48f, 0.34f, 1]);
    private static readonly Surface ColliderSurface = new("Collider", [0.1f, 0.65f, 1, 0.35f], "BLEND", DoubleSided: true);
    public int TerrainCount { get; private set; }
    public IReadOnlyList<Poi> Pois => pois;
    internal sealed record Poi(string Type, string Label, string Name, string Path, float X, float Y, float Z)
    {
        public Vector3 Location() => new(X, Y, Z);
    }

    private sealed record Node(string Name, bool Active, Matrix4x4 Local, long Parent,
        List<AssetFileInfo> Components);

    public void Export(AssetsFileInstance file)
    {
        var nodes = new Dictionary<long, Node>();
        foreach (var info in file.file.GetAssetsOfType(AssetClassID.GameObject))
        {
            var gameObject = assets.Read(file, info);
            var components = gameObject["m_Component"]["Array"].Children
                .Select(item => assets.Resolve(file, item["component"]))
                .Where(item => item.HasValue && item.Value.File == file)
                .Select(item => item!.Value.Info).ToList();
            var transform = components.FirstOrDefault(component =>
                component.TypeId is (int)AssetClassID.Transform or (int)AssetClassID.RectTransform);
            if (transform is null)
                continue;
            var field = assets.Read(file, transform);
            var rotation = field["m_LocalRotation"];
            var quaternion = new Quaternion(rotation["x"].AsFloat, rotation["y"].AsFloat, rotation["z"].AsFloat, rotation["w"].AsFloat);
            var local = Matrix4x4.CreateScale(UnityGeometry.Vector(field["m_LocalScale"]))
                * Matrix4x4.CreateFromQuaternion(quaternion)
                * Matrix4x4.CreateTranslation(UnityGeometry.Vector(field["m_LocalPosition"]));
            nodes.Add(transform.PathId, new(gameObject["m_Name"].AsString, gameObject["m_IsActive"].AsBool,
                local, field["m_Father"]["m_PathID"].AsLong, components));
        }

        var states = new Dictionary<long, Matrix4x4?>();
        var pending = new HashSet<long>();
        Matrix4x4? World(long id)
        {
            if (states.TryGetValue(id, out var previous))
                return previous;
            if (!pending.Add(id))
                throw new InvalidDataException("Cycle in Unity transform hierarchy.");
            var node = nodes[id];
            Matrix4x4? parent = nodes.ContainsKey(node.Parent) ? World(node.Parent) : Matrix4x4.Identity;
            Matrix4x4? result = node.Active && parent.HasValue ? node.Local * parent.Value : null;
            pending.Remove(id);
            states.Add(id, result);
            return result;
        }

        Matrix4x4? WorldOfBone(AssetTypeValueField pointer) =>
            pointer["m_FileID"].AsInt == 0 && nodes.ContainsKey(pointer["m_PathID"].AsLong)
                ? World(pointer["m_PathID"].AsLong) : null;

        var lod0 = new HashSet<long>();
        var lowerLods = new HashSet<long>();
        foreach (var (id, node) in nodes)
        {
            if (!World(id).HasValue)
                continue;
            foreach (var component in node.Components.Where(item => item.TypeId == (int)AssetClassID.LODGroup))
            {
                var field = assets.Read(file, component);
                if (!Enabled(field))
                    continue;
                var lods = field["m_LODs"]["Array"].Children;
                for (var i = 0; i < lods.Count; i++)
                foreach (var renderer in lods[i]["renderers"]["Array"].Children)
                {
                    var pointer = renderer["renderer"];
                    if (!pointer.IsDummy && pointer["m_FileID"].AsInt == 0)
                        (i == 0 ? lod0 : lowerLods).Add(pointer["m_PathID"].AsLong);
                }
            }
        }
        lowerLods.ExceptWith(lod0);

        var paths = new Dictionary<long, string>();
        string PathOf(long id)
        {
            if (paths.TryGetValue(id, out var known)) return known;
            var node = nodes[id];
            return paths[id] = nodes.ContainsKey(node.Parent) ? $"{PathOf(node.Parent)}/{node.Name}" : node.Name;
        }

        foreach (var (id, node) in nodes)
        {
            if (World(id) is not { } world)
                continue;
            var filter = node.Components.FirstOrDefault(item => item.TypeId == (int)AssetClassID.MeshFilter);
            var path = PathOf(id);
            var explicitWall = Contains(path, "PlayerBlocker", "InvisibleWall", "MapBound", "StageBound", "NoEntry", "OutOfBounds");
            var visible = node.Components.Any(item => item.TypeId is (int)AssetClassID.MeshRenderer or (int)AssetClassID.SkinnedMeshRenderer && Enabled(assets.Read(file, item)));
            foreach (var component in node.Components)
            {
                var type = (AssetClassID)component.TypeId;
                if (type is not (AssetClassID.MeshRenderer or AssetClassID.SkinnedMeshRenderer or AssetClassID.Terrain or AssetClassID.BoxCollider
                    or AssetClassID.MeshCollider or AssetClassID.SphereCollider or AssetClassID.CapsuleCollider
                    or AssetClassID.TerrainCollider or AssetClassID.MonoBehaviour))
                    continue;
                try
                {
                    var field = assets.Read(file, component);
                    if (!Enabled(field))
                        continue;
                    if (type == AssetClassID.MonoBehaviour)
                    {
                        ReadPoi(file, field, node.Name, path, world.Translation);
                        continue;
                    }
                    if (type == AssetClassID.MeshRenderer)
                    {
                        if (filter is not null && !Contains(path, "PlayerBlocker") && !lowerLods.Contains(component.PathId))
                            RenderMesh(file, node, field, filter, world);
                        continue;
                    }
                    if (type == AssetClassID.SkinnedMeshRenderer)
                    {
                        if (!Contains(path, "PlayerBlocker") && !lowerLods.Contains(component.PathId))
                            RenderSkinnedMesh(file, node.Name, path, field, world, WorldOfBone);
                        continue;
                    }
                    if (type == AssetClassID.Terrain)
                    {

                        RenderTerrain(file, field["m_TerrainData"], node.Name, TerrainWorld(world));
                        continue;
                    }
                    if (!field["m_IsTrigger"].IsDummy && field["m_IsTrigger"].AsBool)
                        continue;

                    Geometry? geometry;
                    var colliderWorld = world;
                    switch (type)
                    {
                        case AssetClassID.BoxCollider:
                            geometry = UnitBox;
                            colliderWorld = Matrix4x4.CreateScale(UnityGeometry.Vector(field["m_Size"])) * Center(field, world);
                            break;
                        case AssetClassID.MeshCollider:
                            geometry = ReadMesh(file, field["m_Mesh"]);
                            break;
                        case AssetClassID.SphereCollider:
                            var radius = field["m_Radius"].AsFloat;
                            geometry = UnitSphere;
                            colliderWorld = Matrix4x4.CreateScale(radius) * Center(field, world);
                            break;
                        case AssetClassID.CapsuleCollider:
                            var capsuleRadius = field["m_Radius"].AsFloat;
                            if (capsuleRadius <= 0) continue;
                            var ratio = Math.Max(2, field["m_Height"].AsFloat / capsuleRadius);
                            if (ratio == 2) geometry = UnitSphere;
                            else if (!capsules.TryGetValue(ratio, out geometry))
                                capsules.Add(ratio, geometry = UnityGeometry.Capsule(1, ratio, 1));
                            var rotation = field["m_Direction"].AsInt switch
                            {
                                0 => Matrix4x4.CreateRotationZ(-MathF.PI / 2),
                                2 => Matrix4x4.CreateRotationX(MathF.PI / 2),
                                _ => Matrix4x4.Identity
                            };
                            colliderWorld = Matrix4x4.CreateScale(capsuleRadius) * rotation * Center(field, world);
                            break;
                        default:
                            geometry = ReadTerrain(file, field["m_TerrainData"]);
                            colliderWorld = TerrainWorld(world);
                            break;
                    }
                    if (geometry is not null)
                    {
                        colliders.Add(node.Name, geometry, colliderWorld, _ => ColliderSurface);
                        if (explicitWall || (!visible && type is AssetClassID.BoxCollider or AssetClassID.MeshCollider && WallShape(geometry, colliderWorld)))
                            walls.Add((path, geometry, colliderWorld, explicitWall));
                    }
                }
                catch (Exception exception) when (exception is IOException or InvalidDataException or ArgumentException or IndexOutOfRangeException or OverflowException or DummyFieldAccessException)
                {
                    warnings.Add($"{node.Name} ({type}): {exception.Message}");
                }
            }
        }
    }

    private void RenderMesh(AssetsFileInstance file, Node node, AssetTypeValueField renderer, AssetFileInfo filter, Matrix4x4 world)
    {
        var geometry = ReadMesh(file, assets.Read(file, filter)["m_Mesh"]);
        if (geometry is null)
            return;
        var batch = renderer["m_StaticBatchInfo"];
        var first = batch.IsDummy ? 0 : batch["firstSubMesh"].AsUShort;
        var count = batch.IsDummy ? 0 : batch["subMeshCount"].AsUShort;
        if (count > 0)
        {
            var key = (geometry, (int)first, (int)count);
            if (!slices.TryGetValue(key, out geometry))
                slices.Add(key, geometry = UnityGeometry.Slice(key.Item1, first, count));
            world = Matrix4x4.Identity;
        }
        AddRenderMesh(file, node.Name, renderer, geometry, world);
    }

    private void AddRenderMesh(AssetsFileInstance file, string name, AssetTypeValueField renderer, Geometry geometry, Matrix4x4 world, object? extras = null)
    {
        var slots = renderer["m_Materials"]["Array"].Children;
        scene.Add(name, geometry, world, index => slots.Count == 0
            ? UnityMaterials.Default : materials.Read(file, slots[Math.Min(index, slots.Count - 1)]), extras);
    }

    private Geometry? ReadMesh(AssetsFileInstance file, AssetTypeValueField pointer)
    {
        if (assets.Resolve(file, pointer) is not { } mesh)
            return null;
        return ReadMesh(mesh.File, mesh.Info);
    }

    private Geometry? ReadMesh(AssetsFileInstance file, AssetFileInfo info, AssetTypeValueField? field = null)
    {
        var key = (file, info.PathId);
        if (!meshes.TryGetValue(key, out var geometry))
        {
            geometry = UnityGeometry.Mesh(assets, field ?? assets.Read(file, info));
            meshes.Add(key, geometry);
        }
        return geometry;
    }

    private Geometry? ReadTerrain(AssetsFileInstance file, AssetTypeValueField pointer)
    {
        if (assets.Resolve(file, pointer) is not { } asset)
            return null;
        var key = (asset.File, asset.Info.PathId);
        if (terrains.TryGetValue(key, out var terrain))
            return terrain;
        var heightmap = assets.Read(asset.File, asset.Info)["m_Heightmap"];
        var heights = heightmap["m_Heights"]["Array"].Children.Select(item => item.AsShort).ToArray();
        var scale = UnityGeometry.Vector(heightmap["m_Scale"]);

        terrain = UnityGeometry.Terrain(heightmap["m_Resolution"].AsInt, scale, heights);
        terrains.Add(key, terrain);
        return terrain;
    }

    // Unity Terrain is axis-aligned: TerrainData supplies its dimensions and Transform supplies its origin.
    private static Matrix4x4 TerrainWorld(Matrix4x4 world) => Matrix4x4.CreateTranslation(world.Translation);

    private static Matrix4x4 Center(AssetTypeValueField field, Matrix4x4 world) =>
        Matrix4x4.CreateTranslation(UnityGeometry.Vector(field["m_Center"])) * world;

    private static bool Enabled(AssetTypeValueField field) =>
        field["m_Enabled"].IsDummy || field["m_Enabled"].AsBool;

    public void ExportBoundaries(GlbWriter output)
    {
        var explicitOnly = walls.Any(wall => wall.Explicit);
        foreach (var wall in walls)
            if (!explicitOnly || wall.Explicit) output.Add(wall.Name, wall.Mesh, wall.World, _ => ColliderSurface);
    }

    private static bool WallShape(Geometry geometry, Matrix4x4 world)
    {
        if (geometry.Positions.Length == 0) return false;
        var min = new Vector3(float.PositiveInfinity);
        var max = new Vector3(float.NegativeInfinity);
        foreach (var local in geometry.Positions)
        {
            var point = Vector3.Transform(local, world);
            min = Vector3.Min(min, point);
            max = Vector3.Max(max, point);
        }
        var extent = max - min;
        return extent.Y >= 0.8f && Math.Min(extent.X, extent.Z) < extent.Y && Math.Max(extent.X, extent.Z) >= extent.Y * 0.5f;
    }

    private static bool Contains(string path, params string[] terms) => terms.Any(term => path.Contains(term, StringComparison.OrdinalIgnoreCase));

    private void ReadPoi(AssetsFileInstance file, AssetTypeValueField field, string name, string path, Vector3 position)
    {
        if (assets.Resolve(file, field["m_Script"]) is not { } script) return;
        var key = (script.File, script.Info.PathId);
        if (!scripts.TryGetValue(key, out var className))
        {
            var value = assets.Read(script.File, script.Info)["m_ClassName"];
            scripts.Add(key, className = value.IsDummy ? "" : value.AsString);
        }
        var category = className switch
        {
            "PortalController" => ("portal", "换图传送口"),
            "BuyMachineController" => ("vending", "自动售货机"),
            "ChairSitController" => ("chair", "可坐座椅"),
            "ToiletController" => ("toilet", "厕所隔间"),
            "CommonDoorController" => ("door", "可交互房门"),
            "ElevatorEntranceController" => ("elevator", "电梯"),
            "ConbiniCallRegiAreaController" => ("register", "收银呼叫区"),
            "InteractAreaController" => ("interact", Contains(path, "Pinpon") ? "住户门铃" :
                Contains(path, "vending") ? "售货机交互" : Contains(path, "changing room") ? "试衣帘" :
                Contains(path, "GoodsTake") ? "货架取货" : Contains(path, "Elevator") ? "电梯轿厢" : "互动区"),
            _ when Contains(className, "Washer") && Contains(className, "Controller") => ("washer", "洗衣机"),
            _ when Contains(className, "Handcuff") && Contains(className, "Controller") => ("handcuff", "手铐交互"),
            _ => ("", "")
        };
        if (category.Item1.Length == 0) return;
        var poi = new Poi(category.Item1, category.Item2, name, path, position.X, position.Y, position.Z);
        var duplicate = pois.FindIndex(other => other.Type == poi.Type && Vector3.DistanceSquared(other.Location(), position) < 0.25f * 0.25f);
        if (duplicate < 0) pois.Add(poi);
        else if ((pois[duplicate].Label == "互动区" && poi.Label != "互动区") ||
            (pois[duplicate].Label == poi.Label && poi.Path.Length > pois[duplicate].Path.Length)) pois[duplicate] = poi;
    }
}
