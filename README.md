# VectorDB — Build a Vector Database from Scratch in C++

A fully working **Vector Database** built from scratch in C++ with a web UI.  
Implements **HNSW**, **KD-Tree**, and **Brute Force** search algorithms side-by-side, plus a **RAG pipeline** powered by a local LLM via Ollama.

> Built as an educational project to show how production vector databases like Pinecone, Weaviate, and Chroma actually work under the hood.

---

## What This Project Does

| Feature | Description |
|---|---|
| **3 Search Algorithms** | HNSW, KD-Tree, Brute Force — run all three and compare speed |
| **3 Distance Metrics** | Cosine similarity, Euclidean distance, Manhattan distance |
| **16D Demo Vectors** | 64 starter vectors across 4 categories (CS, Math, Food, Sports) |
| **2D PCA Scatter Plot** | Live visualization of semantic space — watch clusters form |
| **Real Document Embedding** | Paste any text → Ollama embeds it with `nomic-embed-text` (768D) |
| **RAG Pipeline** | Ask questions about your documents → HNSW retrieves context → local LLM answers |
| **Full REST API** | CRUD endpoints: insert, delete, search, benchmark, hnsw-info |

---

## How It Works

```
Your Text
    │
    ▼
Ollama (nomic-embed-text)          ← converts text to a 768-dimensional vector
    │
    ▼
HNSW Index (C++)                   ← indexes the vector in a multilayer graph
    │
    ▼
Semantic Search                    ← finds nearest neighbors in vector space
    │
    ▼
Ollama (llama3.2)                  ← reads retrieved chunks, generates an answer
    │
    ▼
Answer
```

**HNSW (Hierarchical Navigable Small World)** is the same algorithm used by Pinecone, Weaviate, Chroma, and Milvus. It builds a multilayer graph where each layer is progressively sparser — searches start at the top layer and zoom in, achieving O(log N) complexity instead of O(N) for brute force.

---

## Prerequisites

Install the following tools on Windows:

1. **MSYS2** (gives you g++ compiler)
2. **Git**
3. **Ollama** (for document embeddings and AI answers)
4. **Node.js 22 LTS or newer** with npm (for building the Next.js frontend)

---

## Step-by-Step Setup (Windows)

### Step 1 — Install MSYS2 (C++ Compiler)

1. Go to **https://www.msys2.org** and download the installer
2. Run the installer, keep default path (`C:\msys64`)
3. After install, open **MSYS2 UCRT64** from Start Menu (the orange icon)
4. Run these commands inside the MSYS2 terminal:

```bash
pacman -Syu
```
*(Close and reopen the terminal if it asks you to)*

```bash
pacman -S mingw-w64-ucrt-x86_64-gcc mingw-w64-ucrt-x86_64-sqlite3
```

5. Add g++ to your Windows PATH:
   - Press `Win + R`, type `sysdm.cpl`, press Enter
   - Click **Advanced** → **Environment Variables**
   - Under **System variables**, find **Path**, click **Edit**
   - Click **New** and add: `C:\msys64\ucrt64\bin`
   - Click OK on all windows
   - **Open a new PowerShell** and verify:
   ```
   g++ --version
   ```
   You should see something like `g++ (GCC) 15.x.x`

---

### Step 2 — Install Git

1. Go to **https://git-scm.com/download/win** and download Git for Windows
2. Run the installer with default settings
3. Verify in PowerShell:
```
git --version
```

---

### Step 3 — Install Ollama (Local AI Models)

1. Go to **https://ollama.com** and click **Download for Windows**
2. Run the installer
3. Ollama starts automatically in the system tray
4. Open **PowerShell** and pull the two required models:

```powershell
ollama pull nomic-embed-text
```
*(~274 MB — this is the embedding model)*

```powershell
ollama pull llama3.2
```
*(~2 GB — this is the language model)*

5. Verify Ollama is running:
```powershell
ollama list
```
You should see both models listed.

> **Minimum specs for Ollama:** 8GB RAM recommended. The models will use ~3GB total.

---

### Step 4 — Clone the Repository

Open **PowerShell** and run:

```powershell
git clone https://github.com/YOUR_USERNAME/VectorDB.git
cd VectorDB
```

*(Replace `YOUR_USERNAME` with the actual GitHub username)*

---

### Step 5 — Compile the C++ Server

Inside the `VectorDB` folder, run:

```powershell
g++ -std=c++17 -O2 main.cpp -o db -lsqlite3 -lws2_32
```

This produces `db.exe`. It takes about 10–20 seconds.

> **Troubleshooting:**
> - `g++: command not found` → MSYS2 not in PATH, redo Step 1 point 5
> - `undefined reference to WSA...` → missing `-lws2_32` flag, add it
> - Takes too long? Remove `-O2` for faster (but slower executable) compile

---

### Build the Next.js frontend

Run these commands in the repository root before starting the C++ server. The build writes the production frontend to `out/`. The server serves those files and the vector API on the same port. It falls back to the original `index.html` if the export is absent.

```powershell
npm.cmd ci
npm.cmd run build
```

For live editing, start the C++ server and run `npm.cmd run dev` in a second terminal. Open http://localhost:3000. Development requests go to http://127.0.0.1:8080 by default. To use another backend during development, set `$env:NEXT_PUBLIC_VECTOR_API = 'http://127.0.0.1:8081'` before starting Next.js. Leave this variable unset for a same-origin production build.

### Step 6 — Run Everything

**Terminal 1** — Start Ollama (if not already running):
```powershell
ollama serve
```
*(If Ollama is already in the system tray, skip this)*

**Terminal 2** — Start the VectorDB server:
```powershell
./db
```

For a different port and a loopback-only listener, run `.\db.exe 8082 127.0.0.1` and open http://127.0.0.1:8082. Run the executable from the repository root so it can find the exported frontend.

The startup line prints the selected port, database path and context limit.

**Open your browser** and go to:
```
http://localhost:8080
```

---

## Using the application

- **Explorer** opens with a live example query. Change the query, algorithm, distance metric or neighbor count and press Enter to search. Select any match, point or collection record to inspect its description and embedding. Drag the map to pan, use its zoom controls, or toggle HNSW graph links.
- **Add vector** inserts a 16-dimensional demo vector. A record’s detail dialog also supports deletion. Open **Index diagnostics** to benchmark the current query, inspect HNSW layers and view the query embedding.
- **Documents** embeds text through Ollama and lists its stored chunks. Each indexed document also gets a 16-dimensional preview on the explorer map.
- **Ask AI** retrieves the requested number of chunks and sends them to the local model. Expand a retrieved source to read the underlying text.

---

## Database and model settings

The first launch seeds 64 illustrative 16-dimensional vectors across four categories. The engine stores vectors, document text, embeddings and IDs in `data/singularity.sqlite3`. Restart from the same working directory to reopen it. To choose a database explicitly, run:

```powershell
.\db.exe 8083 127.0.0.1 D:\Projects\Singularity\data\singularity.sqlite3
```

The previous engine kept data only in its running process. A new SQLite file starts with the demo collection. Database files are ignored by Git. Search indexes are rebuilt in RAM on first use after a restart. The explorer loads the collection and graph into the browser, so available memory and rendering time still matter for large indexes.

Use `POST /insert/batch` with `{"items":[...]}` to add up to 1,024 vectors in one transaction. Each item has the same fields as `POST /insert`. A failed batch commits zero rows. Document indexing embeds overlapping 250-word chunks in batches of up to 16, then commits all chunks and the optional 16-dimensional map preview together.

Ask AI defaults to eight candidate chunks and a requested **16,384-token window**. The controls can request up to 32 chunks and select a smaller window per question. To configure the default and maximum window for this engine process:

```powershell
$env:SINGULARITY_CONTEXT = '32768'
.\db.exe 8083 127.0.0.1
```

The engine accepts 2,048–131,072 tokens. The usable window depends on the Ollama model and available memory. The prompt builder budgets conservatively by UTF-8 bytes, reserves space for the model template and up to 1,024 generated tokens, and returns only the excerpts actually sent. The response includes Ollama's reported prompt and answer token counts.

The moon/sun control in the header changes the frontend theme. It follows the system preference until you choose a theme, then remembers your choice in this browser.

To run the integration checks against a disposable SQLite database, use `python tests/engine_smoke.py .\db.exe`. Add `--ollama` to exercise actual embedding, source retrieval and generation with the installed local models.

## REST API Reference

The server exposes a full REST API at `http://localhost:8080`.

### Demo Vector Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/search?v=f1,f2,...&k=5&metric=cosine&algo=hnsw` | K-NN search |
| `POST` | `/insert` | Insert a demo vector |
| `DELETE` | `/delete/:id` | Delete by ID |
| `GET` | `/items` | List all demo vectors |
| `GET` | `/benchmark?v=...&k=5&metric=cosine` | Compare all 3 algorithms |
| `GET` | `/hnsw-info` | HNSW graph structure and layer stats |
| `GET` | `/stats` | Database statistics |

### Document & RAG Endpoints

| Method | Endpoint | Body | Description |
|---|---|---|---|
| `POST` | `/doc/insert` | `{"title":"...","text":"..."}` | Embed and store document |
| `GET` | `/doc/list` | — | List all stored documents |
| `DELETE` | `/doc/delete/:id` | — | Delete document chunk |
| `POST` | `/doc/ask` | `{"question":"...","k":8,"contextWindow":16384}` | RAG: retrieve + generate |
| `GET` | `/status` | — | Ollama status and model info |

### Example: Search via curl

```powershell
curl "http://localhost:8080/search?v=0.9,0.8,0.7,0.6,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0.1,0.1&k=3&metric=cosine&algo=hnsw"
```

### Example: Ask a question via curl

```powershell
curl -X POST http://localhost:8080/doc/ask `
  -H "Content-Type: application/json" `
  -d '{"question":"What is dynamic programming?","k":3}'
```

---

## Project Structure

```
VectorDB/
├── main.cpp        ← HTTP routes, configuration and engine startup
├── engine/         ← SQLite storage, search indexes, seed data and Ollama integration
├── vendor/         ← Pinned nlohmann/json header
├── httplib.h       ← Single-header HTTP server library (cpp-httplib)
├── app/            ← Next.js entry point, layout and workspace styles
├── components/     ← Map, search, library and AI views
├── lib/            ← API client, demo embeddings and PCA
├── index.html      ← Original standalone frontend
└── README.md       ← This file
```

## Algorithm Deep Dive

### HNSW (Hierarchical Navigable Small World)

Nodes are inserted into a multilayer graph. Each node randomly gets assigned a maximum layer. Layer 0 has all nodes with many connections; higher layers have fewer nodes (exponentially fewer) with longer-range connections.

**Insert:** Start at the top layer, greedily find the nearest node, drop a layer, repeat. At each layer from your assigned max down to 0, run a beam search (ef_construction=200) and connect to the M nearest neighbors bidirectionally.

**Search:** Same greedy descent from top layer. At layer 0, expand to ef nearest candidates using a priority queue.

**Why it's fast:** The upper layers act like a highway — you quickly get to the right neighborhood, then zoom in at layer 0.

### KD-Tree (K-Dimensional Tree)

Binary space partitioning. Each node splits space along one dimension (cycling through all dimensions). Search prunes entire subtrees when the closest possible point in that subtree can't beat the current best — the "ball within hyperslab" check.

**Weakness:** Degrades with high dimensions (curse of dimensionality). Works well for ≤20D, becomes close to brute force at 768D.

### Why HNSW Wins at High Dimensions

KD-Tree pruning relies on axis-aligned distance bounds. In high dimensions, almost all the space is near the boundary of the hypersphere — no subtrees get pruned. HNSW's graph-based approach doesn't have this problem.

---

## Common Issues

| Problem | Fix |
|---|---|
| `Ollama: OFFLINE` in header | Run `ollama serve` in a terminal |
| Embedding takes forever | Ollama is downloading the model on first use, wait 2 min |
| `g++: command not found` | Add `C:\msys64\ucrt64\bin` to Windows PATH |
| Port 8080 already in use | Kill the process: `netstat -ano \| findstr 8080` then `taskkill /PID <pid> /F` |
| LLM answer is slow | Normal — llama3.2 takes 10–30s on a laptop CPU. Use llama3.2:1b for faster answers |

### Use a Smaller/Faster LLM

If llama3.2 is too slow on your laptop, switch to the 1B model:

```powershell
ollama pull llama3.2:1b
```

Then change the `genModel` value in [the Ollama client](engine/rag.hpp).
```cpp
const std::string embedModel = "nomic-embed-text", genModel = "llama3.2:1b";
```
Recompile and restart.

---

## License

MIT — use this however you want.