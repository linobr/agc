# Enhance scan textures locally

Use this optional tool to make a copy of a textured GLB with AI-enhanced base-colour images. Smaller textures get twice the width and height. Large textures retain their native resolution. It runs on the local CPU. It keeps the original mesh, UVs, materials’ other texture channels and scene layout. AI can estimate finer edges and also introduce halos or false detail. Compare the results before using them. Geometry, holes, lighting and baked-in shadows remain as scanned.

## In the browser

Open **Enhance scan → Options → Save AI texture copy**. No API key, Node.js or object search models are required. On first use AGC downloads the verified 240 KB ESPCN weights from Hugging Face and about 28 MB of runtime files from AGC. Only the model and runtime are requested. A worker processes the original embedded colour images on your device. Cancelling terminates it. Large maps may take several minutes.

On touch devices the browser rejects an output image above 16,777,216 pixels before allocation. For a larger atlas use a desktop browser or the local process. Each image up to 4096 pixels on both axes is doubled independently. Larger images keep their resolution. The saved GLB includes the original data. Import it in a new scene to compare. The visual adjustments and gameplay in a project are separate.

## Set up the optional local process

In the AGC Local folder, use Node.js 22 or later with npm. The scan AI installer downloads the runtime, analysis models and texture model. If you already used the installer, go straight to the editor.

```sh
node scripts/vision/setup.mjs
```

To add the texture model alone to an older working installation, run `node scripts/vision/texture.mjs --install`. The installer fetches the model from Hugging Face. It checks the 240,078-byte file against a pinned SHA-256 and saves it as `super-resolution-10.onnx` under `~/.agc/vision-v1`. Set `AGC_VISION_HOME` to the same absolute folder for both commands and for processing if you use a custom cache. The installer reuses a matching file. If verification fails, move the damaged model aside before reinstalling.

## Save from the editor

Open **Advanced → Scan → Options → Save AI texture copy** in AGC Local. The browser sends only individual embedded colour images to its own local process. It assembles the copy from the original GLB. Crops, shading settings and gameplay stay in the AGC project. Select **Cancel texture copy** to stop. Processing a large image can take several minutes.

## Process a copy offline

```sh
node scripts/vision/texture.mjs "Room scan.glb" "Room enhanced.glb"
```

Use local paths. The output must be a new file. The command checks the model again on every run and reads images from the GLB itself. The scan stays on this computer. No API key or credits are required.

Open the new GLB with **Import model** in a new scene. Keep the original alongside any existing AGC projects. They may require the exact source bytes to reopen.

**Treat both files as private.** The copy retains the original binary data, including every original image, and appends the new images. A shared copy or exported game may expose the original photos and hidden surfaces.

## Supported input and limits

- GLB 2.0 with one embedded binary buffer, up to 128 MiB input, 8 MiB JSON and 250 MiB output.
- One to eight distinct embedded JPEG or PNG images used in standard PBR base colour. A texture shared with an occlusion, normal or roughness channel keeps its original image for that channel.
- Single-frame 8-bit images with normal orientation, at most 32 MiB encoded per image and 8192 pixels per side. The command has a combined input budget of 67,108,864 pixels. The editor processes one image at a time, applying the scale decision to each separately.
- In the offline command, if any map exceeds 4096 pixels on either axis or the combined images exceed 16,777,216 pixels, all maps receive a native-resolution enhancement pass. This keeps 8192 × 2048 and 8192 × 8192 scan atlases at their original size. Smaller inputs get 2× enlargement.
- The command rejects external images, compressed texture extensions and unsupported colour maps. It creates the output only after all colour maps succeed.
- Allow roughly 2 GB of available memory for large scans. A 4096 × 4096 map becomes 8192 × 8192 and may exceed a mobile device’s graphics limits. Try a smaller source on those devices.

## Model and method

The [ONNX Model Zoo super-resolution-10 model card](https://huggingface.co/onnxmodelzoo/super-resolution-10/blob/395472c4b6b92f788357237983d83fd913cfe7e3/README.md) lists the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). The [model documentation](https://github.com/onnx/models/tree/main/validated/vision/super_resolution/sub_pixel_cnn_2016) describes the ESPCN architecture from [Wenzhe Shi and colleagues](https://arxiv.org/abs/1609.05158). The installer retrieves the [unchanged ONNX file at the pinned revision](https://huggingface.co/onnxmodelzoo/super-resolution-10/resolve/395472c4b6b92f788357237983d83fd913cfe7e3/super-resolution-10.onnx) with SHA-256 `85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e`.

AGC runs overlapping 224 × 224 luminance tiles, discards the border of each prediction and samples the model’s 3× prediction at the chosen output resolution. A rolling band of source pixels keeps large maps within a fixed memory budget. AGC blends a limited brightness adjustment into the original colours at native resolution or a cubic enlargement at 2×. Transparency is preserved at native size and interpolated at 2×. JPEG images are re-encoded at quality 95. PNG images retain transparency.

## Developer verification

From the source checkout with development dependencies installed, run the optional integration test after setup.

```sh
AGC_TEST_TEXTURE=1 npx --no-install playwright test tests/vision-texture.spec.js
```

The test builds synthetic textured triangles, blocks fetch in the CLI and checks PNG alpha, dimensions, preserved binary data and overwrite protection. The default test run exercises GLB handling without any model download.
