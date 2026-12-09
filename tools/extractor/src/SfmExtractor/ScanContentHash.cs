using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

namespace SfmExtractor;

internal static class ScanContentHash
{
    public static byte[] SampleBundle(string path)
    {
        // Size, modification time and three bounded samples keep large bundles cheap to fingerprint.
        using var stream = File.OpenRead(path);
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        Span<byte> metadata = stackalloc byte[16];
        BinaryPrimitives.WriteInt64LittleEndian(metadata, stream.Length);
        BinaryPrimitives.WriteInt64LittleEndian(metadata[8..], File.GetLastWriteTimeUtc(path).Ticks);
        hash.AppendData(metadata);

        var buffer = new byte[(int)Math.Min(stream.Length, 64 * 1024)];
        var last = stream.Length - buffer.Length;
        foreach (var offset in new[] { 0L, last / 2, last }.Distinct())
        {
            stream.Position = offset;
            stream.ReadExactly(buffer);
            hash.AppendData(buffer);
        }
        return hash.GetHashAndReset();
    }

    public static string ForScene(byte[] bundleHash, string scene)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        hash.AppendData(bundleHash);
        hash.AppendData(Encoding.UTF8.GetBytes(scene));
        return Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant();
    }

    public static string ForMod(byte[] config, string bundlePath)
    {
        using var bundle = File.OpenRead(bundlePath);
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        hash.AppendData(SHA256.HashData(config));
        hash.AppendData(SHA256.HashData(bundle));
        return Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant();
    }
}
