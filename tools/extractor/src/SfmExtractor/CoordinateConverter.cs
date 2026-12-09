using System.Numerics;

namespace SfmExtractor;

// Each reflection is its own inverse.
public static class CoordinateConverter
{
    public static Vector3 Position(Vector3 value) => new(-value.X, value.Y, value.Z);
    public static Vector3 Normal(Vector3 value) => Position(value);
    public static (int, int, int) Triangle((int First, int Second, int Third) value)
        => (value.First, value.Third, value.Second);
    public static Quaternion Rotation(Quaternion value) => new(value.X, -value.Y, -value.Z, value.W);
    public static double Yaw(double degrees) => -degrees;
}
