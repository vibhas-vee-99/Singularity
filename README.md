# Singularity

Singularity is a local document search and question-answering app built with **C++17, SQLite, Next.js, and Ollama**. Upload your own documents, see which passages match a question, and inspect the sources behind a generated answer. The vector explorer lets you compare HNSW, KD-Tree, and brute-force search in the same app.

- [Run locally on Windows](#run-locally-on-windows)
- [Try an example](#try-an-example)
- [How it works](#how-it-works)
- [Development and API](#development)

## Run locally on Windows

### 1. Install the prerequisites

- Install [Git for Windows](https://git-scm.com/download/win) and [Node.js 22 or newer](https://nodejs.org/en/download). Node.js includes npm.
- Install [MSYS2](https://www.msys2.org/). Open **MSYS2 UCRT64** from the Start menu and run:

```bash
pacman -Syu
```

If MSYS2 asks you to close the terminal, reopen **MSYS2 UCRT64** and run the update again. Then install the compiler and SQLite:

```bash
pacman -S --needed mingw-w64-ucrt-x86_64-gcc mingw-w64-ucrt-x86_64-sqlite3
```

Add `C:\msys64\ucrt64\bin` to your Windows user **Path**, adjusting it if you installed MSYS2 elsewhere. Open a new **PowerShell** window and check the tools:

```powershell
git --version
node --version
npm.cmd --version
g++ --version
```

- Install [Ollama for Windows](https://ollama.com/download/windows) if you want to upload documents, search their contents, or use Ask AI. The vector explorer and library browsing work with Ollama offline.

### 2. Clone and build

Run these commands in PowerShell:

```powershell
git clone https://github.com/vibhas-vee-99/Singularity.git
cd Singularity
npm.cmd ci
npm.cmd run build
g++ -std=c++17 -O2 main.cpp -o db.exe -lsqlite3 -lws2_32
```

The frontend build creates `out/`. The C++ server serves those files and the API on the same port.

### 3. Start Singularity

Run this from the repository root and leave the terminal open:

```powershell
.\db.exe 8084 127.0.0.1
```

Open [Singularity in your browser](http://127.0.0.1:8084/#explorer). To stop the server, press **Ctrl+C** in the terminal.

### 4. Set up document search and Ask AI

Start Ollama from the Windows Start menu, or click **Start Ollama** in Singularity's footer if it shows **Ollama offline**. If you use the command line, `ollama serve` starts the service when it is offline.

In a second PowerShell window, download the models once:

```powershell
ollama pull nomic-embed-text
ollama pull llama3.2
ollama list
```

`nomic-embed-text` powers uploads and document search. `llama3.2` generates answers in Ask AI.

## Try an example

1. Open **Documents**, set the title to **Observatory notes**, and paste this text: “Juniper Station measures nighttime light pollution. Its team records sky brightness every ten minutes from sunset to sunrise.”
2. Click **Add document**. The saved passage appears under **Stored chunks**.
3. Open **Explorer → Document search** and search for **What does Juniper Station measure?** Select the matching document dot to inspect the passage and its cosine distance.
4. Open **Ask AI** and ask the same question. Expand the source to see the excerpt supplied to the model.

## Use the app

| View | What you can do |
| --- | --- |
| **Documents** | Paste text or upload TXT, Markdown, CSV, TSV, DOCX, or a PDF with selectable text. Click **Add document** to index it. **Stored chunks** lists the passages you have saved, with a title and text preview for each. |
| **Explorer → Document search** | Ask a question to find relevant passages. The graph links your query to matching documents. Click a document dot to see its passages and cosine distances. Smaller distances indicate closer matches. |
| **Explorer → Vector index** | View your indexed vectors in a 2D PCA plot. Compare HNSW, KD-Tree, and brute force using the vector search controls. **Search quality** measures how closely HNSW results match exact search. |
| **Ask AI** | Generate an answer from retrieved passages. Expand a source to read the excerpt the model received. |

The upload form supports DOCX and PDF files up to 128 MiB. Scanned PDFs need OCR before import. Keep the tab open until indexing finishes.

## How it works

```mermaid
flowchart LR
    A["Next.js workspace"] -->|Text chunks or query| B["C++ engine"]
    B -->|Embed text| C["Ollama"]
    B <-->|Store or retrieve passages| D["SQLite"]
    B -->|Question and retrieved passages| C
    B -->|Matches, sources, or answer| A
```

The browser extracts text from uploaded files and sends chunks in batches. The engine commits an import to SQLite once all chunks have been embedded. During search, the engine embeds the question and ranks passages by cosine distance. Ask AI then builds a context budget and sends the selected excerpts to the generation model.

The vector explorer projects vectors to two dimensions for display. Its **Search quality** report uses brute-force results as the baseline for HNSW recall, so you can see how changing the search breadth affects both recall and latency.

## Where your data goes

Singularity saves extracted text, document titles, embeddings, and index records in `data/singularity.sqlite3` in the repository. The original files stay where you selected them from. Ollama runs on your machine, and the app sends embedding and generation requests to `127.0.0.1:11434`. The database is ignored by Git, so each clone starts with its own local library.

Start Singularity from the same repository folder to reopen your database. You can also pass a database path explicitly:

```powershell
.\db.exe 8084 127.0.0.1 .\data\singularity.sqlite3
```

## Troubleshooting

| Problem | What to check |
| --- | --- |
| PowerShell cannot find `g++` | Check the MSYS2 UCRT64 installation and your **Path**. Open a new PowerShell session after editing it. |
| The browser cannot connect | Keep the `db.exe` terminal open and use the port printed at startup. If port 8084 is busy, run `.\db.exe 8085 127.0.0.1` and use port 8085 in the browser. |
| The browser shows the original UI | Run `npm.cmd run build` and start the engine from the repository root so it can load `out/`. |
| **Engine online** and **Ollama offline** | The C++ server is running. Start Ollama separately for document search, uploads, and Ask AI. |
| Ollama is online but a model is missing | Run `ollama list` and pull the missing model using the commands above. |

## Development

Start the engine at the port the Next.js development server expects:

```powershell
.\db.exe 8080 127.0.0.1
```

In a second PowerShell window, run `npm.cmd run dev` and open [the Next.js development server](http://localhost:3000). For a different engine port, set `$env:NEXT_PUBLIC_VECTOR_API = 'http://127.0.0.1:8084'` before running the dev server. Leave that variable unset for the production build, where the engine serves the frontend and API together.

- [main.cpp](main.cpp) contains the HTTP routes and engine startup.
- [engine/](engine/) contains search algorithms, SQLite storage, and Ollama integration.
- [app/](app/), [components/](components/), and [lib/](lib/) contain the web interface, API client, document parsing, and PCA projection.

Run the engine integration checks against a disposable database with `python tests/engine_smoke.py .\db.exe`. Add `--ollama` to exercise embedding, retrieval, and answer generation with the installed models.

### Search and storage settings

- The vector index seeds 64 example vectors across four categories. It supports cosine, Euclidean, and Manhattan distances. Search benchmarks report recall against exact search and measure query latency.
- Document import stores up to 250 words and 1,800 UTF-8 bytes per chunk, with up to 30 words of overlap. The library shows 50 chunks per page. Above 4,096 stored chunks, document retrieval scans SQLite vectors to bound RAM use.
- Ask AI defaults to eight candidate chunks and a requested context window of 16,384 tokens. To raise the engine's context limit, set `$env:SINGULARITY_CONTEXT = '32768'` before starting it. The engine accepts 2,048 to 131,072 tokens. The usable window depends on the model and available memory.

### HTTP API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/status` | Ollama availability and model settings |
| GET | `/items`, `/hnsw-info`, `/stats` | Indexed vectors and engine statistics |
| GET | `/search`, `/benchmark` | Vector search and recall measurements |
| POST | `/benchmark/suite` | Compare search quality over several queries |
| POST | `/insert`, `/insert/batch` | Add vectors, with up to 1,024 items per batch |
| DELETE | `/delete/:id` | Remove a vector |
| POST | `/doc/insert` | Index text from a single JSON request |
| GET | `/doc/list?limit=50` | List stored chunks and previews |
| DELETE | `/doc/delete/:id` | Remove a stored chunk |
| POST | `/doc/search` | Retrieve passages for a question |
| POST | `/doc/ask` | Retrieve passages and generate an answer |

To retrieve passages with the engine running on port 8084:

```powershell
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8084/doc/search' `
  -ContentType 'application/json' `
  -Body (@{ question = 'What is dynamic programming?'; k = 3 } | ConvertTo-Json)
```

The single-request `/doc/insert` endpoint accepts up to 8 MiB of JSON. For larger documents, use the Documents form or the staged API at `/doc/import/{token}`, where the token is 32 lowercase hexadecimal digits. Send POST requests to `/begin`, `/batch`, and `/finish` under that URL. Each batch sends `offset` and `texts`. Use the returned chunk count as the next offset. The final request sends `chunks`, `title`, and a 16-dimensional `previewEmbedding`. DELETE the import URL to discard an unfinished import.

## License

MIT.
