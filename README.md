# MetaOntic智能绘图 · DeepSeek Harness AI 绘图插件

[English](https://github.com/wxsimon2022/dsh-metaontic-image/blob/master/README.en.md) · [npm](https://www.npmjs.com/package/dsh-metaontic-image) · [AI 文档索引](https://github.com/wxsimon2022/dsh-metaontic-image/blob/master/llms.txt)

**MetaOntic智能绘图**（MetaOntic Image，包名 `dsh-metaontic-image`）让你在 DeepSeek Harness（DSH）对话中用文字生成图片，也能上传参考图继续编辑。你可以连接云端图片模型或本地 ComfyUI，在工作台用同一段提示词对比多个模型的结果。

## 如何在 DeepSeek Harness 中生成第一张图？

1. 在插件市场搜索 **MetaOntic智能绘图**。如果市场仍显示旧名称，可以搜索 **MetaOntic Image** 或 **dsh-metaontic-image**。
2. 安装后，打开左侧「插件」，进入插件设置。使用云端服务时，填写对应的 API 密钥并保存默认模型。使用本地 ComfyUI 时，填写服务地址、导入工作流并设为默认。
3. 回到对话，试试下面的描述。

> 画一张横版旅行明信片。雨后的苏州小巷里，一只橘猫坐在青石桥上。用淡彩水彩风格，右上角留白，方便后面写字。

### 如何用参考图改图？

选择刚生成的图片或上传自己的图片，分别说明哪些细节要保留、哪些地方要改。

> 保留橘猫的姿势、石桥和右上角的留白，把时间改成傍晚，让两岸灯笼的暖光倒映在水里。

## 在工作台里挑选和整理图片

- **找灵感**　从灵感库挑选示例，按自己的主题修改提示词。
- **比较效果**　用多个模型绘制同一场景，或批量生成一组候选图，比较构图、色彩和细节。
- **整理作品**　在图库回看历史图片，把候选图拖到无限画布上并排查看。
- **制作动图**　选择支持 GIF 的模型，描述动作和循环方式，例如让水面轻轻泛起涟漪。

经常切换模型时，可以在插件设置里开启对话输入栏的模型选择和工作台快捷入口。

## 选择图片服务

- **MetaOnticAI**　可在[服务网站注册](https://ai.bileego.com/sign-up?aff=VzYr)并获取密钥。使用多个兼容通道时，可以分别保存每个通道的服务地址、模型和密钥。
- **云端模型**　支持火山 Seedream、OpenAI、Google Gemini、通义万相、xAI 和智谱等服务。生成和编辑可以分别指定模型。
- **本地 ComfyUI**　在插件设置中填写服务地址，导入已有工作流并选择默认工作流。也可以保存多个工作流，按创作需要切换。

## 常见问题

### 为什么能文生图，却不能编辑图片？

生成模型和编辑模型可以分别设置。请检查编辑模型是否接受图片输入，以及当前服务是否开放该模型的图片编辑功能。

### 怎样比较不同模型的出图效果？

在工作台选择多个模型，保持提示词一致。比如用上面的明信片示例，对比各模型能否保留右上角的空白，再把候选图拖到无限画布上查看细节。

### 所有模型都能生成透明背景或 GIF 吗？

这两项能力取决于模型和服务。制作 GIF 时，请选择支持动图的模型，并在提示词中说明哪些部分运动、哪些部分保持静止。

### 自定义请求图片缓存如何启用自动清理？

默认目录无需配置。如果设置了 `requestCacheDir`，请使用专用目录的绝对路径，并在其中创建空文件 `.dsh-request-images`。缺少标记时，插件跳过该目录的自动清理。通过符号链接重定向的默认目录也需要标记。

## 安全与许可

请勿公开分享密钥或含有密钥的截图。发现安全问题时，请按[安全说明](https://github.com/wxsimon2022/dsh-metaontic-image/blob/master/SECURITY.md)私下报告。

[MIT 许可协议](https://github.com/wxsimon2022/dsh-metaontic-image/blob/master/LICENSE)
