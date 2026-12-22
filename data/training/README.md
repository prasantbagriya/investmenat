# InvestMant Trading Model Training Dataset (Dipprofit Archive)

Structured corpus and supervised fine-tuning (SFT) datasets extracted from `https://www.dipprofit.com/` (`robots.txt` explicitly permits `GPTBot`, `ClaudeBot`, `PerplexityBot`, `CCBot`).

## What Is Included

1. **`dipprofit_manifest.json`** (committed): Complete statistics, source list, PDF inventory (17 PDFs / 580 pages), topic distribution, and paths.
2. **`investmant_distilled_rules_sft.jsonl`** (committed): Clean, original distilled Q&A training examples covering SMC, ICT, IFVG, BPR, Breakers, IDM, Supply & Demand, Candlesticks, Chart Patterns, RSI, MACD, Bollinger Bands Squeeze, ATR Stop Loss, Chandelier Exit, Kelly Criterion, Breakeven Win Rate, Expectancy, Hedging, Crypto OI/Funding, and Macro News Risk.
3. **Local Raw Archive (gitignored at `data/dipprofit_raw/`):**
   - `pdfs/` — All 17 downloaded PDF guides (`580` pages total).
   - `dipprofit_pdfs_clean.jsonl` — Page-by-page extracted PDF text (`561,136` chars).
   - `dipprofit_articles_clean.jsonl` — `159` cleaned trading/education articles (`2,481,702` chars).
   - `dipprofit_rag_chunks.jsonl` — `2,050` overlapping semantic chunks ready for vector DB / embeddings RAG.
   - `training/gemini_sft_full.jsonl` — `2,019` examples in **Gemini Supervised Fine-Tuning** format.
   - `training/chatml_sft_full.jsonl` — `2,019` examples in **OpenAI / Llama / Qwen / Unsloth LoRA** `messages` format.

## How to Train Your Own Model Later

### Option 1: Gemini Supervised Fine-Tuning (Google AI Studio / Vertex AI)
- Upload `data/dipprofit_raw/training/gemini_sft_full.jsonl` (or start with `investmant_distilled_rules_sft.jsonl` for fast rule alignment).
- Set base model to a tunable Gemini Flash model, review training loss, and copy the tuned model endpoint into InvestMant's `clientGemini.ts`.

### Option 2: Open-Source LoRA / QLoRA (Qwen / Llama / DeepSeek) via Unsloth or Colab
- Load `data/dipprofit_raw/training/chatml_sft_full.jsonl`.
- Train a lightweight LoRA adapter (rank 16–32, lr `2e-4`, 2–3 epochs on T4/A100 GPU) using `messages` ChatML formatting.
- Export to GGUF / vLLM / Ollama and serve behind your own endpoint.

### Option 3: Zero-Training Runtime RAG (Already Active!)
- InvestMant's live `Chart assistant` already uses a lightweight runtime playbook retriever in `public/mws-charts/js/quant/knowledge.js` + deterministic chart calculators in `public/mws-charts/js/quant/smc.js`, so every chart question pulls the most relevant distilled rules automatically.

> Note: Keep raw third-party PDFs and full scraped articles out of public repositories (`data/dipprofit_raw/` is gitignored). Datasets are for personal educational research and system prototyping.
