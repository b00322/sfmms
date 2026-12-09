import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, relative, sep } from 'node:path';
import { Readable } from 'node:stream';

export function inside(root: string, file: string) {
  const path = relative(root, file);
  return path !== '' && path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
}

export class Assets {
  private paths = new Map<string, { file: string; root: string; type: string }>();

  add(file: string, root: string, type: string) {
    const url = 'sfm-asset://local/' + randomUUID();
    this.paths.set(url, { file, root, type });
    return url;
  }

  clear() {
    this.paths.clear();
  }

  async serve(request: Request): Promise<Response> {
    const asset = this.paths.get(request.url);
    if (!asset || request.method !== 'GET') return new Response(null, { status: 404 });
    try {
      const actual = await realpath(asset.file);
      if (!inside(asset.root, actual) || basename(actual) !== basename(asset.file)) {
        return new Response(null, { status: 403 });
      }
      const info = await stat(actual);
      if (!info.isFile()) return new Response(null, { status: 404 });
      const stream = Readable.toWeb(createReadStream(actual));
      return new Response(stream as ReadableStream, {
        headers: {
          'Content-Type': asset.type,
          'Content-Length': String(info.size),
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  }
}
