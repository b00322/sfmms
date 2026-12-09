using System.Text.Json;

namespace SfmExtractor;

public static class Program
{
    private static readonly JsonSerializerOptions ScanJsonOptions = new(JsonSerializerDefaults.Web);

    public static int Main(string[] args) => Run(args, Console.Out, Console.Error);

    public static int Run(string[] args, TextWriter output, TextWriter error)
    {
        if (args is ["health"])
        {
            output.WriteLine(JsonSerializer.Serialize(new
            {
                schemaVersion = "1.0.0",
                status = "ok",
                extractorVersion = typeof(Program).Assembly.GetName().Version!.ToString(3),
                dotnetRuntime = Environment.Version.ToString(),
                supportedUnityVersions = new[] { "2022.3.62f2", "2022.3.62f2c1" },
                capabilities = new
                {
                    officialDataUnity3d = true,
                    modAssetBundle = true,
                    terrainMesh = true,
                    colliderExport = true,
                    textureDecode = true
                },
                warnings = Array.Empty<string>()
            }));
            return 0;
        }

        if (args.Length > 0 && args[0] is "scan" or "extract")
        {
            string[] required = args[0] == "scan" ? ["--game-dir"] : ["--game-dir", "--map", "--out"];
            var options = new Dictionary<string, string>(StringComparer.Ordinal);
            for (var index = 1; index + 1 < args.Length; index += 2)
            {
                var key = args[index];
                var value = args[index + 1];
                if (!required.Contains(key) || string.IsNullOrWhiteSpace(value) ||
                    value.StartsWith("--", StringComparison.Ordinal) || !options.TryAdd(key, value))
                    break;
            }

            if (args.Length == 1 + required.Length * 2 && options.Count == required.Length)
            {
                if (args[0] == "scan")
                {
                    try
                    {
                        var scan = MapScanner.Scan(options["--game-dir"]);
                        output.WriteLine(JsonSerializer.Serialize(scan, ScanJsonOptions));
                        return 0;
                    }
                    catch (Exception exception) when (exception is IOException or InvalidDataException or UnauthorizedAccessException
                        or ArgumentException or InvalidOperationException or NotSupportedException)
                    {
                        error.WriteLine($"Scan failed: {exception.Message}");
                        return 2;
                    }
                }

                try
                {
                    var result = MapExtractor.Extract(options["--game-dir"], options["--map"], options["--out"]);
                    output.WriteLine(result.ToJsonString());
                    if (Environment.GetEnvironmentVariable("SFM_EXTRACTOR_MEASURE_PEAK") == "1")
                    {
                        using var process = System.Diagnostics.Process.GetCurrentProcess();
                        error.WriteLine($"peakWorkingSetBytes={process.PeakWorkingSet64}");
                    }
                    return 0;
                }
                catch (Exception exception) when (exception is IOException or InvalidDataException or UnauthorizedAccessException
                    or ArgumentException or InvalidOperationException or NotSupportedException or IndexOutOfRangeException or OverflowException)
                {
                    error.WriteLine($"Extract failed: {exception}");
                    return 2;
                }
            }
        }

        error.WriteLine("Usage: sfm-extractor health | scan --game-dir <path> | extract --game-dir <path> --map <id|bundlePath> --out <cacheDir>");
        return 1;
    }
}
