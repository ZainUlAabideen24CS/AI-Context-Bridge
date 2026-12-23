<div align="center">

<img src="public/icons/icon-128.png" alt="AI Context Bridge logo" width="96" height="96" />

# AI Context Bridge

**Take a conversation from one AI and continue it in another — privately, in your browser.**

![Chrome](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Tests](https://img.shields.io/badge/tests-vitest-6E9F18?logo=vitest&logoColor=white)
![Privacy](https://img.shields.io/badge/data-stays%20on%20your%20device-success)

</div>

---

## What it does

You are deep into a chat with ChatGPT, Claude, Gemini, Perplexity or DeepSeek, and you want to carry on in a different AI — without explaining everything again.

**AI Context Bridge** reads the open conversation, builds a clean summary you can edit, and lets you copy it (or the whole chat) into a new AI in one click.

1. **Extract** — reads the whole conversation from the page (long chats are scrolled automatically).
2. **Summarize** — creates a structured context summary: goal, all your requests, decisions, completed work, problems, next steps.
3. **Continue** — copy the summary or the full chat, save it locally, or open another AI in a new tab.

<!--
Add screenshots after you take them, then remove this comment:

<p align="center">
  <img src="docs/screenshots/popup.png" alt="Popup" width="320" />
  <img src="docs/screenshots/summary.png" alt="Summary" width="320" />
</p>
-->

## Features

- **Five platforms to read from:** ChatGPT, Claude, Gemini, Perplexity and DeepSeek.
- **Five platforms to continue in:** the same five, opened from a dropdown.
- **Full chat or summary:** *Copy summary* for a short context, *Copy full chat* for the complete transcript (who said what, in order).
- **Works on very long chats:** the page is scrolled automatically and the pieces are stitched together, so older messages are not lost.
- **Clean summaries:** removes page clutter, pasted terminal output, source links and earlier summaries pasted into the chat.
- **English and Roman Urdu/Hindi:** the rules understand requests like *"banao"*, *"chahiye"*, *"masla"*, *"ho gaya"*.
- **Editable and savable:** edit the summary in the popup and save it in your browser for later.
- **Private by design:** everything runs locally. No server, no account, no analytics.

## Supported platforms

| Platform | Read conversation | Continue in |
| --- | :---: | :---: |
| ChatGPT | ✅ | ✅ |
| Claude | ✅ | ✅ |
| Gemini | ✅ | ✅ |
| Perplexity | ✅ | ✅ |
| DeepSeek | ✅ | ✅ |

> Chat sites change their page layout from time to time. If extraction stops working on one of them, please open an issue.

## Install (from source)

Requirements: [Node.js](https://nodejs.org/) 18 or newer and Google Chrome (or another Chromium browser).

```bash
git clone https://github.com/<your-username>/ai-context-bridge.git
cd ai-context-bridge
npm install
npm run build
```

Then load it into Chrome:

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `dist` folder of this project.
4. Pin **AI Context Bridge** to the toolbar.

## How to use

1. Open a conversation on ChatGPT, Claude, Gemini, Perplexity or DeepSeek.
2. Click the extension icon. The page is recognised automatically.
3. Press **Extract conversation** (long chats can take a minute — keep the popup open).
4. Press **Summarize** to build the summary, or **Copy full chat** to copy the whole conversation.
5. Pick another AI under **Continue in another AI**, press **Open**, and paste.

## How it works

```
Page ──► Detect platform ──► Extract messages ──► Clean ──► Classify ──► Summary
          (service worker)    (content script,      (remove   (rule-based,   (Markdown,
                               auto-scroll)          noise)    no AI)         editable)
```

| Step | What happens | Code |
| --- | --- | --- |
| Detect | Recognises the platform from the page address. | `src/shared/platform-matching.ts` |
| Extract | One adapter per platform reads user and assistant messages from the page. A scroller collects every message of long chats and joins the pieces without duplicates. | `src/content/adapters/`, `src/content/collect-across-scroll.ts` |
| Clean | Drops page labels, terminal output, tracking links and pasted summaries. | `src/core/process/sanitize.ts` |
| Classify | Sorts sentences into goal, requirements, decisions, work done, problems and next steps using readable rules. | `src/core/process/` |
| Summarize | Builds the Markdown summary, keeps the most important and most recent items per section, and checks every item can be traced back to a message. | `src/core/summarize/` |

The summary is produced by **fixed rules, not by an AI model**, so the same chat always gives the same result and nothing is sent anywhere.

## Privacy and permissions

- Conversation text is read **only when you press Extract** on the tab you are looking at.
- It is processed **inside your browser**. Nothing is uploaded, nothing is sold, there is no tracking.
- Saved summaries are kept in `chrome.storage.local` on your device.

| Permission | Why it is needed |
| --- | --- |
| `activeTab` | Read the chat on the tab you click the extension on. |
| `scripting` | Run the reader on that tab. |
| `storage` | Save your summaries locally. |

There are no broad host permissions.

## Development

```bash
npm install        # install dependencies
npm test           # run the test suite (Vitest)
npm run typecheck  # TypeScript check
npm run build      # build the extension into dist/
npm run dev        # preview the popup UI with Vite
```

After `npm run build`, reload the extension in `chrome://extensions` and refresh the chat page.

### Project structure

```
public/            manifest.json and icons
scripts/           build helpers
src/
  background/      service worker (page detection, extraction requests)
  content/         content script, platform adapters, auto-scroll collector
  core/
    process/       cleaning, classification, deduplication, prioritisation
    summarize/     summary Markdown, overview, validation
    documents/     copy, save, destinations, full-chat transcript
  popup/           the popup UI (React + Tailwind)
  shared/          types shared by all parts
tests/             unit tests
docs/SRS.md        requirements document
```

## Known limitations

- The summary is **rule-based**: it picks and sorts sentences, it does not "understand" the chat like an AI. Treat the top of the summary (goal, requests, latest state) as the most reliable part and edit the rest as needed.
- A problem that was solved later in the chat can still appear under *Problems*.
- Attachments (files, images) are not read; only their names are noted when the page shows them.
- Very long chats are read by scrolling and can take a minute or two.
- Page layouts of the AI sites change; an adapter may need an update when that happens.

## Roadmap

- [ ] Mark problems as solved when a later message resolves them.
- [ ] Read attachments and images where the page allows it.
- [ ] Copilot as a source and destination.
- [ ] Optional summary length (short / detailed).
- [ ] Publish on the Chrome Web Store.

## Contributing

Issues and pull requests are welcome.

1. Fork the repository and create a branch.
2. Run `npm test` and `npm run typecheck` before you open a pull request.
3. When you report a broken platform, include the platform name and, if you can, the page address (without private content).

## License

Released under the [MIT License](LICENSE).

---

<div align="center">
Made by <strong>&lt;Zain Ul Aabideen&gt;</strong> · Logo and name: <strong>AI Context Bridge</strong>
</div>
