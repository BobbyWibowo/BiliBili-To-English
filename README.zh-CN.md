# <img src="https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/refs/heads/main/icon128.png" height="50"> BiliBili To English

在 B 站页面上直接显示英文（或其他语言）翻译，实时生效。

[![Fork signed build](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fgithub.com%2FBobbyWibowo%2FBiliBili-To-English%2Freleases%2Fdownload%2Ffirefox-build%2Fupdates.json&query=%24.addons%5B%27bilibili-to-english-fork%40bobbywibowo.dev%27%5D.updates%5B0%5D.version&label=%E5%B7%B2%E7%AD%BE%E5%90%8D%E7%89%88%E6%9C%AC)](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build)
[![Last build](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fapi.github.com%2Frepos%2FBobbyWibowo%2FBiliBili-To-English%2Freleases%2Ftags%2Ffirefox-build&query=%24.updated_at&label=%E6%9C%80%E8%BF%91%E6%9E%84%E5%BB%BA&cacheSeconds=300)](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build)
[![GitHub issues](https://img.shields.io/github/issues/BobbyWibowo/BiliBili-To-English?color=red)](https://github.com/BobbyWibowo/BiliBili-To-English/issues)
[![GitHub license](https://img.shields.io/github/license/BobbyWibowo/BiliBili-To-English?color=lightgrey)](https://github.com/BobbyWibowo/BiliBili-To-English/blob/main/LICENSE)

<p align="left">
🇨🇳 简体中文 | 🇷🇺 <a href="./README.ru.md">Русский</a> | 🇺🇸 <a href="./README.md">English</a>
</p>

> [!NOTE]
> **更新：2026年10月27日**
>
> **Bilibili 已推出官方国际版**，并内置了英语及其他语种的自动翻译功能。您可以直接访问 [bilibili.com/en](https://bilibili.com/en)。
>
> **本分支仍在持续维护。** 上游项目在 Bilibili 推出国际版后曾将扩展标记为停止维护，但本分支仍在持续开发和维护，面向需要其额外翻译功能、设置和自定义选项的用户。如果 Bilibili 内置翻译已满足您的需求，欢迎使用官方站点；否则，本扩展仍在此处提供并继续维护。


---

## 目录
- [简介](#简介)
- [安装](#安装)
- [截图](#截图)
- [功能](#功能)
- [可选术语集](#可选术语集)
- [支持的语言](#支持的语言)
- [原理](#原理)
- [常见问题](#常见问题)
- [参与贡献](#参与贡献)
- [致谢](#致谢)

---

## 简介

浏览器扩展，实时翻译 B 站的界面、评论、标题和字幕。支持 **Chrome、Firefox、Brave、Opera、Edge** 等。装好、选个语言，浏览时自动显示翻译。

## 安装

### 本分支滚动发布

本分支在[滚动发布页](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build)提供 Chrome 与 Firefox 未签名包，以及已签名的 Firefox XPI。这些构建仅属于本分支，并非上游浏览器商店版本。

### 手动安装

**Chromium 浏览器（Chrome、Edge、Opera、Brave）**
1. 下载仓库 ZIP 文件并解压。
2. 打开 `chrome://extensions/`，启用开发者模式。
3. 点击加载已解压的扩展程序，选择解压后的文件夹。
4. 安装完成，可以关闭开发者模式。

**Firefox**
1. 下载仓库 ZIP 文件并解压。
2. 打开 Firefox，在地址栏输入 `about:debugging#/runtime/this-firefox`。
3. 点击临时载入附加组件…。
4. 选择解压文件夹内的任意文件（如 manifest.json）。
5. 扩展在 Firefox 重启前有效。如需永久安装，请使用[本分支滚动发布](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build)中的已签名 Firefox 版本。

---

## 截图

| 主页 | 视频页 | 评论区 | UP 主/工作室页 |
| :--: | :--: | :--: | :--: |
| <img height="100" src="https://github.com/user-attachments/assets/75418edd-e1e4-4006-9db1-2c75c4328df7" /> | <img height="100" src="https://github.com/user-attachments/assets/05240571-4f36-4362-bc53-5ad8e86b70e8" /> | <img height="100" src="https://github.com/user-attachments/assets/f67bffbd-77ae-4b7c-a21f-b1ff3af3e6d0" /> | <img height="100" src="https://github.com/user-attachments/assets/fd405262-df4f-4f3e-955b-00e1856c6d64" /> |

---

## 功能

- 视频字幕实时翻译
- 整页界面翻译（按钮、菜单、视频信息、UP 主/工作室页面）
- 评论区翻译，直接在页面内阅读
- 双语模式，在译文旁显示原始中文
- 日期及“x 分钟前”等相对时间以您的语言显示
- Google、Microsoft Translator (Web)、Yandex、Azure AI Translator、DeepL、百度、有道与 Papago（付费服务需要您自己的 API 密钥）
- Alt+Shift+Y 开启/关闭翻译
- 工具栏弹出式语言选择器，带国旗图标
- 自动记住语言偏好

---

## 可选术语集

扩展**不内置术语集**；请在弹出主菜单的 **术语集** 面板中按需导入 JSON 列表。术语集会在翻译前替换已知的中文名称和术语；列表顺序即重叠条目的优先级。

| 游戏 | 扩展术语集（JSON） | FluentRead 导出（TSV） |
| --- | --- | --- |
| 原神 | [下载](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/genshin-glossary.json) | [下载](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/genshin-glossary.tsv) |
| 崩坏：星穹铁道 | [下载](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/honkai-star-rail-glossary.json) | [下载](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/honkai-star-rail-glossary.tsv) |
| 绝区零 | [下载](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/zenless-zone-zero-glossary.json) | [下载](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/zenless-zone-zero-glossary.tsv) |
| 星布谷地 | [下载](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/petit-planet-glossary.json) | [下载](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/petit-planet-glossary.tsv) |

JSON 格式、置信度规则与 FluentRead 兼容性说明见 [`glossaries/README.md`](./glossaries/README.md)。

---

## 支持的语言

- 英语 🇬🇧
- 法语 🇫🇷
- 日语 🇯🇵
- 俄语 🇷🇺
- 越南语 🇻🇳
- 印尼语 🇮🇩
- 韩语 🇰🇷
- 泰语 🇹🇭
- 葡萄牙语 🇵🇹
- 西班牙语 🇪🇸

如需添加其他语言，请参阅 [CONTRIBUTING.md](CONTRIBUTING.md)。

---

## 原理

扩展内置常用 B 站术语的本地词典。若未找到词条，则将文本发送至在线翻译接口（Google、Microsoft Translator (Web)、Yandex、Azure AI Translator、DeepL 等）。已启用的服务会按服务列表中的顺序依次尝试，靠后的已启用服务作为后备。页面文字实时替换，无需刷新。

---

## 常见问题

**翻译哪些内容？**  
界面、字幕、评论、标题等页面上可见的文字。

**为什么需要「访问所有网站」的权限？**  
扩展需要读取和修改 B 站页面上的文字才能显示翻译，权限仅在 B 站域名下生效。

**用了哪些翻译服务？**  
内置词典 + 在线翻译接口（如 Google Translate 等），无需额外设置。

**Google 翻译一直失败？**  
Google 在翻译过多内容时有时会暂时限制访问。请在服务列表中启用其他服务，并将其拖动到 Google 上方或下方，以便用作后备。

**会收集数据吗？**  
不会收集任何个人信息。仅待翻译文本会发送给翻译接口，不存储也不追踪。

---

## 参与贡献

欢迎翻译志愿者和开发者参与。详见 [CONTRIBUTING.md](CONTRIBUTION.md)。

---

## 贡献者

<a href="https://github.com/BobbyWibowo/BiliBili-To-English/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=BobbyWibowo/BiliBili-To-English" />
</a>

## 致谢

由 **[LazyScar](https://github.com/LazyScar)** 开发 · 灵感来自 XilkyTofu 的项目 · 感谢所有贡献者。
