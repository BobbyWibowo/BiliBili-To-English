# <img src="https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/refs/heads/main/icon128.png" height="50"> BiliBili To English

Переводите BiliBili на русский (или другой язык) прямо на странице, в реальном времени.

[![Fork signed build](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fgithub.com%2FBobbyWibowo%2FBiliBili-To-English%2Freleases%2Fdownload%2Ffirefox-build%2Fupdates.json&query=%24.addons%5B%27bilibili-to-english-fork%40bobbywibowo.dev%27%5D.updates%5B0%5D.version&label=%D0%BF%D0%BE%D0%B4%D0%BF%D0%B8%D1%81%D0%B0%D0%BD%D0%BD%D0%B0%D1%8F%20%D1%81%D0%B1%D0%BE%D1%80%D0%BA%D0%B0)](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build)
[![Last build](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fapi.github.com%2Frepos%2FBobbyWibowo%2FBiliBili-To-English%2Freleases%2Ftags%2Ffirefox-build&query=%24.updated_at&label=%D0%BF%D0%BE%D1%81%D0%BB%D0%B5%D0%B4%D0%BD%D1%8F%D1%8F%20%D1%81%D0%B1%D0%BE%D1%80%D0%BA%D0%B0&cacheSeconds=300)](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build)
[![GitHub issues](https://img.shields.io/github/issues/BobbyWibowo/BiliBili-To-English?color=red)](https://github.com/BobbyWibowo/BiliBili-To-English/issues)
[![GitHub license](https://img.shields.io/github/license/BobbyWibowo/BiliBili-To-English?color=lightgrey)](https://github.com/BobbyWibowo/BiliBili-To-English/blob/main/LICENSE)

<p align="left">
🇨🇳 <a href="./README.zh-CN.md">简体中文</a> | 🇷🇺 Русский | 🇺🇸 <a href="./README.md">English</a>
</p>

> [!NOTE]
> **Обновление: 27 октября 2026 г.**
>
> **Bilibili выпустила официальную международную версию** со встроенным автоматическим переводом на английский и другие языки. Вы можете перейти на неё напрямую по ссылке [bilibili.com/en](https://bilibili.com/en).
>
> **Этот форк продолжает поддерживаться.** Изначально проект был помечен как неподдерживаемый после запуска международной версии Bilibili, однако этот форк продолжает развиваться и поддерживаться для пользователей, которым нужны его дополнительные функции перевода, настройки и возможности кастомизации. Если встроенного перевода Bilibili вам достаточно, пользуйтесь официальным сайтом; в противном случае расширение по-прежнему доступно и поддерживается здесь.


---

## Содержание
- [Что это делает](#что-это-делает)
- [Установка](#установка)
- [Скриншоты](#скриншоты)
- [Возможности](#возможности)
- [Дополнительные глоссарии](#дополнительные-глоссарии)
- [Поддерживаемые языки](#поддерживаемые-языки)
- [Как это работает](#как-это-работает)
- [Часто задаваемые вопросы](#часто-задаваемые-вопросы)
- [Содействие](#содействие)
- [Благодарности](#благодарности)

---

## Что это делает

Расширение для браузера, переводящее интерфейс, комментарии, названия видео и субтитры BiliBili. Работает в **Chrome, Firefox, Brave, Opera, Edge** и других браузерах на базе Chromium. Установите, выберите язык — переводы появятся автоматически.

## Установка

### Скользящий релиз этого форка

Этот форк публикует неподписанные пакеты Chrome и Firefox, а также подписанный XPI для Firefox на [странице скользящего релиза](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build). Эти сборки относятся только к этому форку и не являются версиями из магазинов исходного проекта.

### Ручная установка

**Браузеры Chromium (Chrome, Edge, Opera, Brave)**
1. Скачайте репозиторий как ZIP и распакуйте.
2. Откройте `chrome://extensions/`, включите режим разработчика.
3. Нажмите Загрузить распакованное расширение и выберите папку.
4. После установки режим разработчика можно отключить.

**Firefox**
1. Скачайте репозиторий как ZIP и распакуйте.
2. Откройте Firefox и перейдите на `about:debugging#/runtime/this-firefox`.
3. Нажмите Загрузить временное дополнение….
4. Выберите любой файл внутри распакованной папки (например, manifest.json).
5. Расширение останется активным до перезапуска Firefox. Для постоянной установки используйте подписанную сборку Firefox из [скользящего релиза этого форка](https://github.com/BobbyWibowo/BiliBili-To-English/releases/tag/firefox-build).

---

## Скриншоты

| Главная | Страница видео | Комментарии | Страница автора/студии |
| :--: | :--: | :--: | :--: |
| <img height="100" src="https://github.com/user-attachments/assets/75418edd-e1e4-4006-9db1-2c75c4328df7" /> | <img height="100" src="https://github.com/user-attachments/assets/05240571-4f36-4362-bc53-5ad8e86b70e8" /> | <img height="100" src="https://github.com/user-attachments/assets/f67bffbd-77ae-4b7c-a21f-b1ff3af3e6d0" /> | <img height="100" src="https://github.com/user-attachments/assets/fd405262-df4f-4f3e-955b-00e1856c6d64" /> |

---

## Возможности

- Перевод субтитров в реальном времени при просмотре видео
- Полный перевод интерфейса (кнопки, меню, информация о видео, страницы авторов/студий)
- Перевод комментариев — читайте, не покидая страницу
- Двуязычный режим: оригинальный китайский рядом с переводом
- Даты и относительное время («x минут назад») отображаются на выбранном языке
- Google, Microsoft Translator (Web), Yandex, Azure AI Translator, DeepL, Baidu, Youdao и Papago (платным сервисам нужен собственный API-ключ)
- Alt+Shift+Y включает и выключает перевод
- Всплывающее окно выбора языка с флагами, доступное из панели инструментов
- Выбранный язык запоминается автоматически

---

## Дополнительные глоссарии

Расширение поставляется **без встроенных глоссариев**; импортируйте только нужные JSON-списки в панели **Глоссарии** главного меню расширения. Они заменяют известные китайские имена и термины до перевода, а порядок списка определяет приоритет при совпадениях.

| Игра | Глоссарий расширения (JSON) | Экспорт для FluentRead (TSV) |
| --- | --- | --- |
| Genshin Impact | [Скачать](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/genshin-glossary.json) | [Скачать](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/genshin-glossary.tsv) |
| Honkai: Star Rail | [Скачать](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/honkai-star-rail-glossary.json) | [Скачать](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/honkai-star-rail-glossary.tsv) |
| Zenless Zone Zero | [Скачать](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/zenless-zone-zero-glossary.json) | [Скачать](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/zenless-zone-zero-glossary.tsv) |
| Petit Planet | [Скачать](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/bte/petit-planet-glossary.json) | [Скачать](https://raw.githubusercontent.com/BobbyWibowo/BiliBili-To-English/main/glossaries/fluentread/petit-planet-glossary.tsv) |

Схема JSON, правила уверенности и примечания по совместимости с FluentRead описаны в [`glossaries/README.md`](./glossaries/README.md).

---

## Поддерживаемые языки

- Английский 🇬🇧
- Французский 🇫🇷
- Японский 🇯🇵
- Русский 🇷🇺
- Вьетнамский 🇻🇳
- Индонезийский 🇮🇩
- Корейский 🇰🇷
- Тайский 🇹🇭
- Португальский 🇵🇹
- Испанский 🇪🇸

Чтобы добавить другой язык, см. [CONTRIBUTING.md](CONTRIBUTING.md).

## Как это работает

В расширение встроен локальный словарь распространённых терминов BiliBili. Если перевода в словаре нет, текст отправляется в онлайн‑сервис перевода (Google, Microsoft Translator (Web), Yandex, Azure AI Translator, DeepL и др.). Включённые сервисы опрашиваются в порядке, указанном в списке сервисов; следующие включённые сервисы используются как резервные. Страница обновляется мгновенно, без перезагрузки.

---

## Часто задаваемые вопросы

**Что именно переводится?**  
Элементы интерфейса, субтитры, комментарии, заголовки — практически всё видимое на странице.

**Почему нужен доступ «ко всем сайтам»?**  
Расширение должно читать и изменять текст на страницах BiliBili. Разрешение действует только на доменах BiliBili.

**Какие сервисы перевода используются?**  
Встроенный словарь и публичные API перевода (Google Translate и др.). Настройка не требуется.

**Google Translate постоянно сбоит?**  
Google иногда временно блокирует запросы при слишком большом объёме перевода. Включите другой сервис в списке сервисов и перетащите его выше или ниже Google, чтобы использовать его как резервный.

**Собираются ли данные?**  
Личные данные не собираются. Только переводимый текст отправляется в API перевода, он не сохраняется и не отслеживается.

---

## Содействие

Приглашаем переводчиков и разработчиков. Подробнее в [CONTRIBUTING.md](CONTRIBUTION.md).

---

## Участники

<a href="https://github.com/BobbyWibowo/BiliBili-To-English/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=BobbyWibowo/BiliBili-To-English" />
</a>

## Благодарности

Разработано **[LazyScar](https://github.com/LazyScar)** · Вдохновлено работой XilkyTofu · Спасибо всем участникам.
