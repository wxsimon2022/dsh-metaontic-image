# MetaOntic Image for DeepSeek Harness

[简体中文](README.md) · [npm](https://www.npmjs.com/package/dsh-metaontic-image) · [Documentation index](llms.txt)

**MetaOntic Image** (MetaOntic智能绘图, `dsh-metaontic-image`) is a DeepSeek Harness (DSH) plugin for text-to-image generation and reference image editing. Generate images in chat, compare models in the workbench and arrange selected results on an infinite canvas.

## Create your first image

Search the DSH plugin marketplace for **MetaOntic智能绘图**, **MetaOntic Image** or **dsh-metaontic-image**. Install the plugin and open its settings under Plugins.

- **Cloud models** — Choose a provider, enter its API key and save a default model. Options include MetaOnticAI, Seedream, OpenAI, Google Gemini, Tongyi Wanxiang, xAI and Zhipu.
- **Local ComfyUI** — Enter your running server’s address, import a workflow and select it as the default. You can save multiple workflows and switch between them.

Try this prompt in chat.

> Paint a landscape postcard of a ginger cat sitting on a stone bridge in Suzhou after rain. Use pale watercolors and leave the top right corner blank for a title.

Select the result as a reference or upload an image, then specify what should change.

> Keep the cat’s pose, the bridge and the blank corner. Change the time to dusk and reflect warm lantern light in the water.

## Working with results

### How can I compare models?

Run the same prompt across several models in the workbench. For the postcard, check which models leave room for the title. You can also generate a batch of variations, revisit them in the gallery and drag your favorites onto the infinite canvas.

### Why does generation work but editing fail?

You can select separate models for generation and editing. Check that your editing model accepts image input and that the provider supports editing with that model.

### Can I create a GIF or use a transparent background?

Support depends on the model and provider. For a GIF, choose a compatible model and describe the loop, for example “Keep the cat still and loop gentle ripples in the water.”

Keep keys out of screenshots and bug reports. See the [security policy](SECURITY.md) and [MIT license](LICENSE).
