<div align="center">

# 🌉 AI Context Bridge

### Carry your AI conversation context from one assistant to another.

**A local-first Chrome extension for extracting conversations, creating reusable summaries, and keeping important AI context within reach.**

[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Vitest](https://img.shields.io/badge/Tests-Vitest-6E9F18?logo=vitest&logoColor=white)](https://vitest.dev/)

</div>

---

## ✨ Overview

AI Context Bridge helps solve a common problem: **valuable context gets trapped inside long AI conversations.**

When you switch to another AI assistant or start a new chat, you often have to explain the project, requirements, decisions, and previous work all over again.

AI Context Bridge makes that process easier. It extracts an open conversation, organizes its messages, generates a reusable summary, and lets you copy or save the context for later.

> **Capture once. Keep the context. Continue anywhere.**

## 🚀 Key Features

<table>
  <tr>
    <td width="50%">
      <h3>🔎 Conversation Extraction</h3>
      Extracts messages from supported AI chat platforms and keeps speaker labels and message order.
    </td>
    <td width="50%">
      <h3>🧠 Structured AI Context</h3>
      Turns lengthy conversations into organized summaries containing useful information and decisions.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <h3>📋 Copy Full Conversation</h3>
      Copy the extracted conversation in a readable format for reuse in another AI assistant.
    </td>
    <td width="50%">
      <h3>📝 Copy Summary</h3>
      Copy a concise, structured summary instead of sharing the entire conversation.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <h3>💾 Local Saving</h3>
      Save generated summaries in browser storage and access them again when needed.
    </td>
    <td width="50%">
      <h3>⚡ Simple Extension Experience</h3>
      Use the focused popup workflow without unnecessary developer-facing tools.
    </td>
  </tr>
</table>

## 🌐 Platform Support

| AI Platform | Conversation Extraction | Summary Generation |
|---|:---:|:---:|
| ChatGPT | ✅ | ✅ |
| Claude | ✅ | ✅ |
| Gemini | ✅ | ✅ |
| DeepSeek | ✅ | ✅ |
| Perplexity | — | — |

**Note:** Perplexity is currently listed as a destination option, but conversation extraction and summary generation are not implemented for it yet.

## 🔄 How It Works

```mermaid
flowchart TD
    A["💬 Open an AI conversation"] --> B["🌉 Launch AI Context Bridge"]
    B --> C["🔎 Extract conversation"]
    C --> D["🧹 Normalize and organize messages"]
    D --> E["🧠 Generate structured summary"]
    E --> F{"What do you need?"}
    F --> G["📋 Copy full conversation"]
    F --> H["📝 Copy summary"]
    F --> I["💾 Save summary locally"]
    G --> J["🚀 Continue in another AI assistant"]
    H --> J
    I --> K["🔁 Reuse saved context later"]
```

## 🧰 Tech Stack

| Technology | Purpose |
|---|---|
| ![Chrome](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white) | Extension platform and APIs |
| ![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black) | Popup user interface |
| ![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white) | Type-safe application development |
| ![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white) | Development and build tooling |
| ![Vitest](https://img.shields.io/badge/Vitest-Testing-6E9F18?logo=vitest&logoColor=white) | Unit testing |
| **Chrome Storage API** | Local storage for saved context |

## 🗂️ Project Structure

The project is organized into focused areas for the extension runtime, platform adapters, shared logic, popup interface, and tests.

```text
AI-Context-Bridge/
├── public/
│   └── manifest.json
├── scripts/
│   └── build-extension.mjs
├── src/
│   ├── background/
│   ├── content/
│   │   └── adapters/
│   ├── core/
│   │   ├── normalize/
│   │   ├── process/
│   │   └── summarize/
│   ├── popup/
│   └── shared/
├── tests/
│   └── unit/
├── package.json
└── README.md
```

*This is a high-level structure overview; exact filenames and folders may vary as the project evolves.*

## ⚙️ Getting Started

### Prerequisites

Make sure you have the following installed:

- [Node.js](https://nodejs.org/) (LTS recommended)
- npm (included with Node.js)
- Google Chrome or another Chromium-based browser

### 1. Clone the repository

```bash
git clone https://github.com/YOUR_USERNAME/AI-Context-Bridge.git
cd AI-Context-Bridge
```

Replace `YOUR_USERNAME` and the repository URL with your actual GitHub details.

### 2. Install dependencies

```bash
npm install
```

### 3. Run the tests

```bash
npm test
```

### 4. Build the extension

```bash
npm run build
```

### 5. Load the extension in Chrome

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode**.
3. Select **Load unpacked**.
4. Choose the generated `dist` folder inside the project.
5. Open a supported AI chat website and launch AI Context Bridge from the extensions menu.

## 🧑‍💻 Development Commands

| Command | Description |
|---|---|
| `npm install` | Install project dependencies |
| `npm test` | Run the test suite |
| `npm run build` | Build the Chrome extension |

## 🔐 Privacy-First Approach

AI Context Bridge is designed around local-first operation.

- 🖥️ Conversation extraction is initiated from the user's active browser tab.
- 💾 Saved summaries are stored locally using browser storage.
- 🌐 The project is not designed to upload conversation content to a project backend.
- 🔍 Review the source code and extension permissions to understand exactly how your build handles data.

**Important:** Browser storage is local to the browser profile and is not the same as encrypted cloud backup. Always avoid saving sensitive information unless you understand the risks.

## 🧪 Testing

The project uses **Vitest** for unit testing.

Run:

```bash
npm test
```

The latest test run recorded during development passed **220 tests**. Test results can change as the codebase is updated, so run the command above to verify the current version.

## 🛣️ Roadmap

- [x] Core conversation extraction for supported platforms
- [x] Structured conversation summaries
- [x] Copy full conversation
- [x] Copy generated summary
- [x] Save summaries locally
- [ ] Improve resilience to AI platform interface changes
- [ ] Expand platform support
- [ ] Add more context export and organization options

## 🤝 Contributing

Suggestions, bug reports, and contributions are welcome.

1. Fork the repository.
2. Create a feature branch: `git checkout -b feature/your-feature`.
3. Make your changes and run the tests.
4. Commit your work: `git commit -m "Add: your feature"`.
5. Push the branch and open a Pull Request.

For bug reports, include the platform, steps to reproduce, and any relevant error details. Do not include private conversation content or secrets.

## 📄 License

No license has been added to this repository yet. Until a license is provided, the project remains under its copyright owner's rights and reuse is not automatically permitted.

---

<div align="center">

### 🌉 AI Context Bridge

**Your conversations. Your context. Your workflow.**

<sub>Built to make switching between AI assistants easier.</sub>

</div>
