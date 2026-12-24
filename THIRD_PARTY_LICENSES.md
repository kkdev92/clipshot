# Third-Party Licenses

What a ClipShot package contains besides its own code. The packages under
`node_modules/` in it carry the full text of their licenses, except for the two
that hold libvips. The LGPL and the GPL, which apply to libvips, are in
[`third-party/`](third-party), and the `README.md` of each of the two lists the
licenses of the libraries inside.

| Package | License | Copyright |
|---------|---------|-----------|
| [sharp](https://github.com/lovell/sharp) | Apache-2.0 | 2013 Lovell Fuller and others |
| `@img/sharp-*`, the part of sharp for one platform | Apache-2.0; on Windows, where libvips is inside, also LGPL-3.0-or-later | 2013 Lovell Fuller and others |
| `@img/sharp-libvips-*`, on macOS and Linux | LGPL-3.0-or-later | see [libvips](#libvips) |
| `@img/sharp-wasm32`, with libvips inside, which sharp uses when it cannot load the part for the platform | Apache-2.0, LGPL-3.0-or-later and MIT | 2013 Lovell Fuller and others |
| [@emnapi/runtime](https://github.com/toyobayashi/emnapi), used by `@img/sharp-wasm32` | MIT | 2021-present Toyobayashi |
| [tslib](https://github.com/microsoft/tslib), used by `@emnapi/runtime` | 0BSD | Microsoft Corporation |
| [@img/colour](https://github.com/lovell/colour) | MIT | Heather Arthur, Josh Junon, Dmitry Ivanov |
| [detect-libc](https://github.com/lovell/detect-libc) | Apache-2.0 | 2017 Lovell Fuller and others |
| [semver](https://github.com/npm/node-semver) | ISC | Isaac Z. Schlueter and Contributors |
| [@kkdev92/vscode-ext-kit](https://github.com/kkdev92/vscode-ext-kit), built into `dist/extension.js` | MIT | 2026 kkdev92 |

## libvips

- **Website:** https://www.libvips.org/
- **GitHub:** https://github.com/libvips/libvips
- **License:** LGPL-3.0-or-later

sharp does its work with libvips, which comes as a precompiled library together
with the libraries it uses itself: once for the platform, and once for
WebAssembly. The `README.md` of each `@img` package that holds it lists them with
their licenses.

### LGPL-3.0-or-later Compliance Notice

This extension includes precompiled libvips binaries as part of the Sharp package. Under the terms of the LGPL-3.0-or-later license, you have the following rights:

1. **Modify the library:** You may modify the libvips library source code
2. **Replace the bundled version:** You may replace the bundled libvips binaries with your own modified version
3. **Obtain source code:** The libvips source code is available at https://github.com/libvips/libvips. The versions of the libraries it comes with, and the scripts that build them, are at https://github.com/lovell/sharp-libvips, for Windows at https://github.com/libvips/build-win64-mxe, and for WebAssembly at https://github.com/kleisauke/wasm-vips

For instructions on building Sharp with a custom libvips version, see: https://sharp.pixelplumbing.com/install#custom-libvips

---

## Development Dependencies

The following development dependencies are used during build and testing only (not included in the distributed extension):

| Package | License |
|---------|---------|
| TypeScript | Apache-2.0 |
| ESLint | MIT |
| esbuild | MIT |
| Vitest | MIT |
| @vscode/vsce | MIT |

---

## License Texts

### MIT License

```
MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Apache License 2.0

See: https://www.apache.org/licenses/LICENSE-2.0

### LGPL-3.0-or-later

See [LGPL-3.0.txt](third-party/LGPL-3.0.txt), and [GPL-3.0.txt](third-party/GPL-3.0.txt), whose terms it builds on.
