<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img alt="Lumen — highlight anything on the web, ask your own private AI tutor" src="docs/images/hero-light.png" width="100%">
</picture>

<br>

<a href="#-quick-start"><img alt="Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-D97757?style=flat-square&labelColor=141413&logo=googlechrome&logoColor=white"></a>
<a href="https://ollama.com"><img alt="Ollama" src="https://img.shields.io/badge/LLM-Ollama%20·%20local-D97757?style=flat-square&labelColor=141413"></a>
<img alt="No API keys" src="https://img.shields.io/badge/API%20keys-none-D97757?style=flat-square&labelColor=141413">
<img alt="Private" src="https://img.shields.io/badge/data-stays%20on%20your%20PC-D97757?style=flat-square&labelColor=141413">
<img alt="Vanilla JS" src="https://img.shields.io/badge/build%20step-none-D97757?style=flat-square&labelColor=141413">
<a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-D97757?style=flat-square&labelColor=141413"></a>

<br><br>

**Lumen turns every article, PDF and set of notes you read into a conversation with a tutor that already knows the page.**<br>
It runs a language model on *your own GPU* through [Ollama](https://ollama.com), so it is free, works offline and never sends your study data anywhere.

[**Quick start**](#-quick-start) · [**Features**](#-features) · [**How it works**](#-how-it-works) · [**Architecture**](#-architecture) · [**FAQ**](#-faq)

</div>

<br>

## ✦ See it in action

Highlight a sentence on any page and a quiet **Ask** pill appears. One click opens the side panel with the selection quoted, and Lumen answers in the context of the whole page.

<p align="center">
  <img alt="Lumen in Chrome: a highlighted sentence on Wikipedia with the Ask pill, and the Lumen side panel explaining it" src="docs/images/in-action.png" width="100%">
</p>

<p align="center"><sub>Every screenshot in this README is real: the extension running in Chrome, with answers from <code>qwen3.5:4b</code> on an RTX&nbsp;4060 laptop.</sub></p>

<br>

## ✦ Why Lumen

<table>
<tr>
<td width="33%" valign="top">

### 🔒 Private by design
The model runs on your machine through Ollama. Chats, snapshots and flashcards live in your browser's IndexedDB. Nothing leaves your computer unless *you* turn on cloud sync.

</td>
<td width="33%" valign="top">

### 📖 Knows the page
Lumen reads the page in the background before you ask: articles, PDFs, Google Docs and Slides. Long pages are searched with **BM25 retrieval**, so answers stay grounded.

</td>
<td width="33%" valign="top">

### 🎓 Built for studying
Not just chat. Interactive **quizzes**, **flashcards with spaced repetition**, tutor styles like **Socratic** and **ELI5**, and a memory of everything you've studied.

</td>
</tr>
</table>

<br>

## ✦ Features

<details open>
<summary><b>Highlight → Ask, on any page</b></summary>
<br>

Select text anywhere and a floating pill appears with **Ask** plus quick actions: *Explain · Explain like I'm 5 · Summarize · Quiz me · Flashcards*. The side panel opens instantly with a ready-to-send prompt; press <kbd>Enter</kbd>.

Works on articles, Google Docs/Slides (via their text export), and PDFs through the built-in **Lumen Reader**, which adds a selectable text layer that Chrome's own PDF viewer doesn't allow extensions to touch.
</details>

<details open>
<summary><b>Freeze-frame Snap</b></summary>
<br>

Press <kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>S</kbd>. The screen freezes, you drag a box, and the snap drops into your prompt. Lumen sends the **image** to a vision-capable model *and* extracts the **real text underneath the box**, so even text-only models can help.

<p align="center"><img alt="Snapping a diagram on Wikipedia, and Lumen explaining a snapped graph" src="docs/images/snap.png" width="100%"></p>
</details>

<details open>
<summary><b>Quizzes, flashcards and spaced repetition</b></summary>
<br>

*Quiz me* generates clickable multiple-choice questions with instant feedback and explanations. *Make flashcards* builds a deck you can save and review with an **SM-2 scheduler** (Again / Hard / Good / Easy). A badge tells you when cards are due.

<p align="center"><img alt="An interactive quiz, generated flashcards, and a spaced-repetition review card" src="docs/images/study.png" width="100%"></p>

Structured output uses Ollama's **JSON-schema mode**, so quizzes and cards parse reliably even from a 4B model.
</details>

<details open>
<summary><b>Memory, history and a personal library</b></summary>
<br>

- **Every chat is saved** and searchable. Lumen offers to *continue where you left off* when you revisit a page.
- **Cross-chat recall:** relevant snippets from earlier study sessions are retrieved and given to the model.
- **Long-term memory:** `/remember I'm preparing for my OS exam` and Lumen keeps it in mind.
- **Library:** flashcard decks, every snap you've taken, bookmarked answers and memories in one place.

<p align="center"><img alt="Library, chat history, and the toolbar popup with the on/off switch in light and dark" src="docs/images/library.png" width="100%"></p>
</details>

<details open>
<summary><b>Calm, Claude-style design in light and dark</b></summary>
<br>

Warm neutrals, hairline borders, a serif for reading (Source Serif 4) and Inter for the interface, both bundled locally. Answers render **Markdown, KaTeX math, tables and highlighted code**. Settings cover the model, context window, tutor style, answer length, language, a learner profile and more.

<p align="center"><img alt="Lumen's welcome screen, a maths answer, the setup guide and settings, all in dark mode" src="docs/images/dark.png" width="100%"></p>
</details>

<details>
<summary><b>Everything else</b></summary>
<br>

| | |
|---|---|
| **Tutor styles** | Tutor · Socratic (guides you with questions) · ELI5 · Exam prep · Concise |
| **Slash commands** | `/summarize` `/concepts` `/quiz` `/flashcards` `/eli5` `/plan` `/glossary` `/mnemonic` `/remember` |
| **Deep think** | One click lets reasoning models like qwen3.5 think before answering hard maths |
| **Read aloud** | Any answer, using the browser's speech synthesis |
| **Export** | Any chat as Markdown, or all your data as a JSON backup |
| **Cloud sync** *(optional)* | Back up to *your own* free Firebase project over plain REST, with no SDK |
| **On/off switch** | The toolbar popup pauses Lumen everywhere; the icon greys out |
| **Shortcuts** | <kbd>Alt</kbd><kbd>Shift</kbd><kbd>L</kbd> open · <kbd>Alt</kbd><kbd>Shift</kbd><kbd>S</kbd> snap · <kbd>Alt</kbd><kbd>Shift</kbd><kbd>A</kbd> ask about selection |

</details>

<br>

## ✦ Quick start

> **You need:** Google Chrome (or Edge) and a GPU with about 4 GB of VRAM or more. Lumen runs on a CPU too, just more slowly.

**1. Install Ollama and a model**

```powershell
winget install Ollama.Ollama
```
```powershell
ollama pull qwen3.5:4b
```

`qwen3.5:4b` handles both chat **and** images, and runs at about 70 tokens/sec on an RTX 4060. Prefer a text-only model? `ollama pull qwen2.5:7b` works too.

**2. Load the extension**

1. Download this repository (**Code → Download ZIP**) and unzip it, or clone it:
   ```bash
   git clone https://github.com/akshit-kun/lumen.git
   ```
2. Open `chrome://extensions` and switch on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Pin Lumen from the puzzle-piece menu.

A setup page opens and checks every step live. When it says **Lumen is ready**, open any Wikipedia article, highlight a sentence and press **Ask**.

<p align="center">
  <img alt="Toolbar popup, light" src="docs/images/popup-light.png" width="300">
  &nbsp;&nbsp;
  <img alt="Toolbar popup, dark" src="docs/images/popup-dark.png" width="300">
</p>

<br>

## ✦ How it works

```mermaid
flowchart LR
    A["📄 Web page / PDF / Google Doc"] -->|content script reads text| B["Page context"]
    S["✂️ Snap region"] -->|image + text under the box| P
    Q["🖍️ Highlighted text"] -->|Ask pill| P
    B -->|"BM25 retrieval (long pages)"| P["Prompt builder<br/>system · page · memory · history"]
    M[("IndexedDB<br/>chats · cards · snaps · memory")] -->|cross-chat recall| P
    P -->|"/api/chat (streaming)"| O["🦙 Ollama on your GPU"]
    O --> U["Side panel<br/>Markdown · KaTeX · quizzes · cards"]
    U --> M
    M -.->|optional outbox sync| F[("Firebase<br/>your own project")]
```

<details>
<summary><b>The engineering details that make it reliable</b></summary>
<br>

| Problem | What Lumen does |
|---|---|
| **Ollama rejects browser extensions** with `403` (origin check) | A `declarativeNetRequest` session rule rewrites the `Origin` header, *only* for Lumen's own requests to Ollama. No environment variables to set. |
| **Silent prompt truncation** (Ollama's small default context) | `num_ctx` is set explicitly and the prompt is **token-budgeted**: system → page excerpts → history → room for the reply. |
| **Model reloads** that cost a minute each | Every request (chat, titles, preload) uses the *same* `num_ctx`, so the model stays resident in VRAM. It's preloaded when the panel opens. |
| **Reasoning models are slow** (qwen3.5 writes about 1,000 hidden tokens by default) | `think: false` by default, with a **Deep think** toggle for hard problems. |
| **Long pages overflow the context** | Pages are chunked by heading and ranked with **BM25**; the intro plus the most relevant chunks are kept in document order. |
| **Chrome's PDF viewer blocks extensions** | PDFs are parsed with **pdf.js** for context, and the **Lumen Reader** renders them with a real text layer. |
| **MV3 forbids remote code** | Every library (marked, DOMPurify, KaTeX, highlight.js, pdf.js) and both fonts are vendored. No build step. |
| **Small models break JSON** | Quizzes and flashcards use Ollama's **JSON-schema** structured output, plus a tolerant parser. |
| **Sync conflicts between devices** | Firestore writes are stamped with **server time** (`REQUEST_TIME`), so device clocks never cause missed edits. Changes queue in an **outbox** and survive going offline. |

</details>

<br>

## ✦ Architecture

```
extension/
├── manifest.json        Manifest V3: side panel, commands, context menus, DNR
├── background.js        service worker: opens the panel, snapshots, shortcuts, menus, Origin rule
├── content/content.js   Ask pill · page reader · freeze-frame snap overlay (closed Shadow DOM)
├── sidepanel/           the app: chat, history, library (SRS), settings, setup
├── reader/              pdf.js reader with a selectable text layer
├── popup/               on/off switch and status
├── shared/
│   ├── ollama.js        streaming client, capability detection, error explanations
│   ├── context.js       chunking · BM25 retrieval · cross-chat recall
│   ├── prompts.js       tutor styles, study actions, JSON schemas
│   ├── db.js            IndexedDB store + sync outbox
│   ├── firebase.js      Firebase Auth + Firestore over REST
│   ├── srs.js           SM-2 spaced repetition
│   └── markdown.js      marked + DOMPurify + KaTeX + highlight.js
├── lib/                 vendored libraries
└── fonts/               Source Serif 4 · Inter (OFL)
```

<details>
<summary><b>Where your data lives</b></summary>
<br>

Everything is stored locally in an IndexedDB database called **`lumen`**. Inspect it any time: right-click the side panel → **Inspect** → **Application** → **IndexedDB**.

| Store | Holds |
|---|---|
| `conversations` | one row per chat: title, page, pinned |
| `messages` | every message, indexed by conversation |
| `snapshots` | snapped images (JPEG data URLs) and the text found under them |
| `decks` · `cards` | flashcards with their SM-2 schedule (`ease`, `interval`, `due`) |
| `memories` | facts saved with `/remember` |
| `outbox` | changes waiting to sync, if cloud sync is on |

</details>

<br>

## ✦ FAQ

<details>
<summary><b>Is this RAG?</b></summary>
<br>
Yes, a lightweight version. Retrieval uses <b>BM25 keyword ranking</b> over page chunks and past messages instead of embeddings, so it needs no second model and is instant. Adding embedding search (for example <code>nomic-embed-text</code>) for hybrid retrieval is on the roadmap.
</details>

<details>
<summary><b>Does it cost anything?</b></summary>
<br>
No. Ollama and the models are free, and Lumen has no server. Optional sync uses Firebase's free tier, in a project you own.
</details>

<details>
<summary><b>Which models work?</b></summary>
<br>
Any Ollama chat model. Lumen auto-picks a good one and detects capabilities: <b>vision</b> models (qwen3.5, qwen2.5vl, gemma3, llava) can read snaps, and <b>thinking</b> models get the Deep think toggle.
</details>

<details>
<summary><b>The first answer is slow</b></summary>
<br>
That's Ollama loading the model from disk, once per boot. Set <b>Settings → Keep model loaded → Always</b>.
</details>

<br>

## ✦ Roadmap

- [ ] Hybrid retrieval with local embeddings
- [ ] Firefox port (sidebar API)
- [ ] Chrome Web Store release
- [ ] Mind-map view of a page's concepts

<br>

## ✦ Credits

Built with [Ollama](https://ollama.com), [pdf.js](https://mozilla.github.io/pdf.js/), [KaTeX](https://katex.org), [marked](https://marked.js.org), [DOMPurify](https://github.com/cure53/DOMPurify) and [highlight.js](https://highlightjs.org). Fonts: [Source Serif 4](https://github.com/adobe-fonts/source-serif) and [Inter](https://rsms.me/inter/), both under the SIL Open Font License. The design takes inspiration from Claude's interface. Lumen is an independent project, not affiliated with Anthropic.

<div align="center">
<br>
<sub>Made for students who'd rather understand than memorise. ✦</sub>
</div>
