using System.Numerics;
using Xunit;

namespace SfmExtractor.Tests;

public class SkinningTests
{
    [Fact]
    public void UnityBindPoseTransposesRotationAndTranslation()
    {
        float[,] unity = { { 0, -1, 0, 3 }, { 1, 0, 0, 4 }, { 0, 0, 1, 5 }, { 0, 0, 0, 1 } };
        var bind = UnityScene.BindPose((row, column) => unity[row, column]);
        var skin = bind * Matrix4x4.CreateTranslation(3, 2, 1);
        Assert.Equal(new Vector3(4, 7, 9), Vector3.Transform(new Vector3(1, 2, 3), skin));
    }

    [Fact]
    public void SingleBoneBakesWithUnitWeight()
    {
        Geometry source = new([Vector3.UnitX], [Vector3.UnitX], null, []);
        var bone = Matrix4x4.CreateRotationZ(MathF.PI / 2) * Matrix4x4.CreateTranslation(2, 3, 4);
        var baked = UnityScene.BakeSkin(source, [bone], Matrix4x4.Identity, 1, (_, _) => (0, 1f));
        Assert.InRange(Vector3.Distance(new(2, 4, 4), baked.Positions[0]), 0, 1e-5f);
        Assert.InRange(Vector3.Distance(Vector3.UnitY, baked.Normals![0]), 0, 1e-5f);
        Assert.Equal(Vector3.UnitX, source.Positions[0]);
    }

    [Fact]
    public void MultipleBonesBlendAndInvalidIndicesUseNodeWorld()
    {
        Geometry source = new([Vector3.UnitY], [Vector3.UnitY], null, []);
        var world = Matrix4x4.CreateTranslation(0, 4, 0);
        var baked = UnityScene.BakeSkin(source, [Matrix4x4.CreateTranslation(8, 0, 0)], world, 2,
            (_, slot) => slot == 0 ? (0, .25f) : (1, .75f));
        Assert.Equal(new Vector3(2, 4, 0), baked.Positions[0]);
        Assert.Equal(Vector3.UnitY, baked.Normals![0]);
    }
}
