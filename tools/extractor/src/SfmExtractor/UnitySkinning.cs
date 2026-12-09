using System.Numerics;
using AssetsTools.NET;
using AssetsTools.NET.Extra;

namespace SfmExtractor;

internal sealed partial class UnityScene
{
    private void RenderSkinnedMesh(AssetsFileInstance file, string name, string path, AssetTypeValueField renderer,
        Matrix4x4 world, Func<AssetTypeValueField, Matrix4x4?> boneWorld)
    {
        if (assets.Resolve(file, renderer["m_Mesh"]) is not { } mesh)
            return;
        var field = assets.Read(mesh.File, mesh.Info);
        if (ReadMesh(mesh.File, mesh.Info, field) is not { } geometry)
            return;
        var bones = SkinArray(renderer["m_Bones"]);
        var poses = SkinArray(field["m_BindPose"]);
        if (bones.Count > 0 && poses.Count > 0)
        {
            var matrices = bones.Select((bone, index) =>
                index < poses.Count && boneWorld(bone) is { } transform
                    ? BindPose(poses[index]) * transform : world).ToArray();
            if (matrices.Any(matrix => !ApproximatelyEqual(matrix, world)))
            {
                var vertices = new UnityGeometry.VertexBuffer(assets, field);
                var indices = vertices.Dimension(13);
                var weights = vertices.Dimension(12);
                if (indices > 0)
                {
                    geometry = BakeSkin(geometry, matrices, world, weights == 0 ? 1 : Math.Min(indices, weights),
                        (vertex, slot) => ((int)vertices.Read(13, vertex, slot),
                            weights == 0 ? 1f : vertices.Read(12, vertex, slot)));
                    world = Matrix4x4.Identity;
                }
                else if (SkinArray(field["m_Skin"]) is { } legacy && legacy.Count == geometry.Positions.Length)
                {
                    geometry = BakeSkin(geometry, matrices, world, 4, (vertex, slot) =>
                        (legacy[vertex][$"boneIndex[{slot}]"].AsInt, legacy[vertex][$"weight[{slot}]"].AsFloat));
                    world = Matrix4x4.Identity;
                }
                else
                    warnings.Add($"{name} (SkinnedMeshRenderer): Missing vertex skin weights; exported the undeformed mesh.");
            }
        }
        AddRenderMesh(file, name, renderer, geometry, world, new { unityPath = path });
    }

    private static IReadOnlyList<AssetTypeValueField> SkinArray(AssetTypeValueField field) =>
        field.IsDummy ? [] : field["Array"].Children;

    internal static Matrix4x4 BindPose(AssetTypeValueField field) =>
        BindPose((row, column) => field[$"e{row}{column}"].AsFloat);

    // Unity multiplies column vectors; System.Numerics multiplies row vectors.
    internal static Matrix4x4 BindPose(Func<int, int, float> element) => new(
        element(0, 0), element(1, 0), element(2, 0), element(3, 0),
        element(0, 1), element(1, 1), element(2, 1), element(3, 1),
        element(0, 2), element(1, 2), element(2, 2), element(3, 2),
        element(0, 3), element(1, 3), element(2, 3), element(3, 3));

    private static bool ApproximatelyEqual(Matrix4x4 left, Matrix4x4 right)
    {
        var delta = left - right;
        for (var row = 0; row < 4; row++)
        for (var column = 0; column < 4; column++)
            if (!(MathF.Abs(delta[row, column]) <= 1e-3f))
                return false;
        return true;
    }

    internal static Geometry BakeSkin(Geometry geometry, Matrix4x4[] matrices, Matrix4x4 world,
        int influences, Func<int, int, (int Bone, float Weight)> influence)
    {
        var positions = new Vector3[geometry.Positions.Length];
        var normals = geometry.Normals is null ? null : new Vector3[positions.Length];
        for (var vertex = 0; vertex < positions.Length; vertex++)
        {
            var position = Vector3.Zero;
            var normal = Vector3.Zero;
            var totalWeight = 0f;
            for (var slot = 0; slot < influences; slot++)
            {
                var (bone, weight) = influence(vertex, slot);
                if (!float.IsFinite(weight) || weight <= 0)
                    continue;
                var matrix = (uint)bone < matrices.Length ? matrices[bone] : world;
                position += Vector3.Transform(geometry.Positions[vertex], matrix) * weight;
                if (geometry.Normals is { } source)
                    normal += Vector3.TransformNormal(source[vertex], matrix) * weight;
                totalWeight += weight;
            }
            positions[vertex] = totalWeight > 0 ? position / totalWeight : Vector3.Transform(geometry.Positions[vertex], world);
            if (normals is not null)
            {
                if (totalWeight == 0)
                    normal = Vector3.TransformNormal(geometry.Normals![vertex], world);
                normals[vertex] = normal.LengthSquared() > 0 ? Vector3.Normalize(normal) : Vector3.Zero;
            }
        }
        return geometry with { Positions = positions, Normals = normals };
    }
}
