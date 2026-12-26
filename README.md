# <img src="https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/refs/heads/main/icon128.png" height="50"> BiliBili To English

Translate BiliBili into English (or another language) right on the page, in real time.

[![Fork signed build](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fgithub.com%2FBobbyWibowo%2FBiliBili-To-English%2Freleases%2Fdownload%2Ffirefox-build%2Fupdates.json&query=%24.addons%5B%27bilibili-to-english-fork%40bobbywibowo.dev%27%5D.updates%5B0%5D.version&label=signed%20build)](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build)
[![Last build](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fapi.github.com%2Frepos%2FBobbyWibowo%2FBiliBili-To-English%2Freleases%2Ftags%2Ffirefox-build&query=%24.updated_at&label=last%20build&cacheSeconds=300)](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build)
[![GitHub issues](https://img.shields.io/github/issues/BobbyWibowo/BiliBili-To-English?color=red)](https://github.com/BobbyWibowo/BiliBili-To-English/issues)
[![GitHub license](https://img.shields.io/github/license/BobbyWibowo/BiliBili-To-English?color=lightgrey)](https://github.com/BobbyWibowo/BiliBili-To-English/blob/main/LICENSE)

<p align="left">
🇨🇳 <a href="./README.zh-CN.md">简体中文</a> | 🇷🇺 <a href="./README.ru.md">Русский</a> | 🇺🇸 English
</p>

> [!NOTE]
> **Update: October 27, 2026**
>
> **Bilibili has released an official global version** with built-in auto-translation for English and other languages. You can access it directly at [bilibili.com/en](https://bilibili.com/en).
>
> **This fork remains maintained.** The upstream project originally marked the extension as unmaintained after Bilibili's global launch, but this fork continues to be developed and maintained for users who want its additional translation features, settings, and customizations. If Bilibili's built-in translations already meet your needs, feel free to use the official site; otherwise, this extension is still available and maintained here.



---

## Contents
- [What it does](#what-it-does)
- [Installation](#installation)
- [Screenshots](#screenshots)
- [Features](#features)
- [Optional glossaries](#optional-glossaries)
- [Supported languages](#supported-languages)
- [How it works](#how-it-works)
- [FAQ](#faq)
- [Contributing](#contributing)
- [Credits](#credits)

---

## What it does

Browser extension that translates the BiliBili interface, comments, video titles, and subtitles. Works on **Chrome, Firefox, Brave, Opera, Edge** and other Chromium‑based browsers. Install, choose a language, and browse — translations appear automatically.

## Installation

### Fork rolling release

This fork publishes unsigned Chrome and Firefox packages, plus a signed Firefox XPI, in its [rolling release](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build). These builds are specific to this fork and are not upstream browser-store releases.

### Manual

**Chromium browsers (Chrome, Edge, Opera, Brave)**
1. Download the repository as a ZIP and extract it.
2. Go to `chrome://extensions/`, enable Developer mode.
3. Click Load unpacked and select the extracted folder.
4. You can disable Developer mode afterwards.

**Firefox**
1. Download the repository as a ZIP and extract it.
2. Open Firefox and go to `about:debugging#/runtime/this-firefox`.
3. Click Load Temporary Add‑on….
4. Select any file inside the extracted folder (e.g. manifest.json).
5. The extension will remain active until you restart Firefox. For permanent installation, use the signed Firefox build from the [fork rolling release](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build).

---

## Screenshots

| Homepage | Video page | Comments | Creator/Studio |
| :--: | :--: | :--: | :--: |
| <img height="100" src="https://github.com/user-attachments/assets/75418edd-e1e4-4006-9db1-2c75c4328df7" /> | <img height="100" src="https://github.com/user-attachments/assets/05240571-4f36-4362-bc53-5ad8e86b70e8" /> | <img height="100" src="https://github.com/user-attachments/assets/f67bffbd-77ae-4b7c-a21f-b1ff3af3e6d0" /> | <img height="100" src="https://github.com/user-attachments/assets/fd405262-df4f-4f3e-955b-00e1856c6d64" /> |

---

## Features

- Real‑time subtitle translation while watching videos
- Full interface translation (buttons, menus, video info, creator/studio pages)
- Comment area translation — read without leaving the page
- Bilingual mode, shows the original Chinese next to the translation
- Dates and "x minutes ago" shown in your language
- Google, Microsoft Translator (Web), Yandex, Azure AI Translator, DeepL, Baidu, Youdao and Papago (paid services need your own API key)
- Alt+Shift+Y to turn translation on/off
- Popup language picker with flag icons, accessible from the toolbar
- Language preference remembered automatically

---

## Optional Glossaries

The extension ships with **no built-in glossaries**; import only the JSON lists you want from the **Glossaries** panel in the popup main menu. They replace known Chinese names and terms before translation, and the list order is the priority when entries overlap.

| Game | Extension glossary (JSON) | FluentRead export (TSV) |
| --- | --- | --- |
| Genshin Impact | [Download](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/genshin-glossary.json) | [Download](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/genshin-glossary.tsv) |
| Honkai: Star Rail | [Download](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/honkai-star-rail-glossary.json) | [Download](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/honkai-star-rail-glossary.tsv) |
| Zenless Zone Zero | [Download](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/zenless-zone-zero-glossary.json) | [Download](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/zenless-zone-zero-glossary.tsv) |
| Petit Planet | [Download](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/petit-planet-glossary.json) | [Download](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/petit-planet-glossary.tsv) |

See [`glossaries/README.md`](./glossaries/README.md) for the JSON schema, confidence behavior, and FluentRead compatibility notes.

---

## Supported Languages

- English 🇬🇧
- Français 🇫🇷
- 日本語 🇯🇵
- Русский 🇷🇺
- Tiếng Việt 🇻🇳
- Indonesia 🇮🇩
- 한국어 🇰🇷
- ไทย 🇹🇭
- Português 🇵🇹
- Español 🇪🇸

See [CONTRIBUTING.md](CONTRIBUTING.md) to add another.

---

## How it works

The extension uses a local dictionary for frequent BiliBili terms. If a term isn’t found, it sends the text to an online translation API (Google, Microsoft Translator (Web), Yandex, Azure AI Translator, DeepL and others). Enabled services are tried in the order shown in the service list, with lower enabled services acting as fallbacks. The page updates in real time — no reload required.

---

## FAQ

**What is translated?**  
UI elements, video subtitles, comments, titles — basically everything visible on the page.

**Why “access to all sites”?**  
It needs to read and modify BiliBili pages to replace text. Permission is only active on BiliBili domains.

**Which translation services are used?**  
A built‑in dictionary plus public translation APIs (Google Translate, etc.). No setup needed.

**Google Translate keeps failing?**  
Google sometimes blocks you for a while if too much gets translated. Enable another service in the service list and drag it above or below Google so it can be used as a fallback.

**Is data collected?**  
No personal data is ever collected. Only the text you translate is sent to the translation API; it isn’t stored or tracked.

---

## Contributing

Translators and developers are welcome. See [CONTRIBUTION.md](CONTRIBUTING.md).

---

## Contributors

<a href="https://github.com/BobbyWibowo/BiliBili-To-English/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=BobbyWibowo/BiliBili-To-English" />
</a>

## Credits

Developed by **[LazyScar](https://github.com/LazyScar)** · Inspired by XilkyTofu’s work · Thanks to all contributors.
