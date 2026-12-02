---
name: install-dsh-metaontic-image
description: Install, configure, verify, or remove the dsh-metaontic-image Bundle in the DSH desktop app. Use when a user wants OpenAI-compatible relay, Seedream, or local ComfyUI image generation in DSH Desktop, cannot find the Image generation settings card, or needs help testing generate_image.
---

# Install DSH MetaOntic Image

DSH Desktop loads the same Web UI client as the browser app. The plugin therefore keeps `dsh.client.platform: "web"`; this is not a browser-only plugin. Desktop support is declared through `engines.dsh` and the DSH 0.2.2 client package set.

1. Confirm the desktop app's DSH runtime is `>=0.2.2-rc.5 <0.3.0` and record its version. Do not pass `--profile desktop` to `dsh --dump-config`; the Electron app owns that profile.
2. Install into the desktop profile unless the user names another profile:

   ```sh
   dsh plugin --profile desktop add <package-tgz-or-package-spec>
   ```

3. If pnpm blocks the dependency's `prepare` script, explain that the allowance executes repository code during installation. Add only the exact package key pnpm reports to the desktop profile's `pnpm-workspace.yaml`, then retry after the user approves.
4. Restart the desktop app. Removing and reinstalling a profile bundle does not hot-reload an open window.
5. Open the Plugins panel from the left sidebar, click `dsh-metaontic-image` under Installed, and configure the image providers on the bundle page. Never print, read back, or commit a key.
6. The shipped configuration has two primary drivers:
   - `MetaonticAI`: OpenAI-compatible relay at `https://ai.bileego.com/v1`; set its API key.
   - `Seedream`: Volcengine Ark; choose `doubao-seedream-5-0-pro-260628` or `doubao-seedream-5-5-261028`. Both expose `1K`, `1.5K`, and `2K`; only 5.5 accepts transparent text-to-image output.
   - Local ComfyUI remains available when selected: enter its URL and import an API-format workflow JSON containing `{{prompt}}`.
7. Test with “生成一张戴墨镜的赛博朋克猫图片”. Confirm one `generate_image` call succeeds and its image renders in the conversation.

For removal, run `dsh plugin --profile desktop remove dsh-metaontic-image` and restart the app. Do not delete the user's credentials unless they explicitly request it.
