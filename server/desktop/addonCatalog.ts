import fs from "node:fs";

/**
 * addonCatalog.ts — the models that the desktop app can download
 *
 * Every file is pinned to one version (commit) and one SHA-256. A download that
 * differs in a single byte is refused. To offer a newer model, change the commit,
 * the checksum and the size here.
 */
export interface AddonFile {
    name: string;
    url: string;
    sha256: string;
    /** Approximate, for the free space check. The server gives the exact size. */
    bytes: number;
    role: "model" | "projector";
}
export interface Addon {
    id: string;
    name: string;
    summary: string;
    does: ("text" | "vision" | "meaning")[];
    memoryGb: number;
    license: { name: string; url: string; commercial: boolean };
    files: AddonFile[];
}

const HF = process.env.ADDONS_MIRROR || "https://huggingface.co";

const BUILT_IN: Addon[] = [
    {
        id: "qwen35",
        name: "Invoice reader model",
        summary: "Reads scanned PDFs and digital invoices with an unclear layout. Also changes templates from a sentence in Template Studio.",
        does: ["text", "vision"],
        memoryGb: 8,
        license: { name: "Apache 2.0", url: "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF", commercial: true },
        files: [
            {
                name: "Qwen3.5-4B-Q4_K_M.gguf", role: "model", bytes: 2_740_000_000,
                url: `${HF}/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_M.gguf`,
                sha256: "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4",
            },
            {
                name: "Qwen3.5-4B-mmproj-F16.gguf", role: "projector", bytes: 672_000_000,
                url: `${HF}/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/mmproj-F16.gguf`,
                sha256: "cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864",
            },
        ],
    },
    {
        id: "meaning",
        name: "Search by meaning",
        summary: "Finds “χαρτί Α4” when you type “copy paper”, and suggests products although the supplier uses other words. For more than 100 languages.",
        does: ["meaning"],
        memoryGb: 4,
        license: { name: "MIT", url: "https://huggingface.co/BAAI/bge-m3", commercial: true },
        files: [
            {
                name: "bge-m3-Q4_K_M.gguf", role: "model", bytes: 438_000_000,
                url: `${HF}/gpustack/bge-m3-GGUF/resolve/2d48f1737679ad900d5c26c5aad5410e9c70fdca/bge-m3-Q4_K_M.gguf`,
                sha256: "6d39681b26c61279ac1f82db35a04a05009e94c415b51c858ff571489a82fc06",
            },
        ],
    },
    {
        id: "qwen25",
        name: "Text model for research",
        summary: "Smaller model for digital invoices only, no scans. The same one as in the Docker version, for comparisons.",
        does: ["text"],
        memoryGb: 6,
        license: { name: "Qwen Research", url: "https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/blob/main/LICENSE", commercial: false },
        files: [
            {
                name: "qwen2.5-3b-instruct-q4_k_m.gguf", role: "model", bytes: 2_105_000_000,
                url: `${HF}/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/7dabda4d13d513e3e842b20f0d435c732f172cbe/qwen2.5-3b-instruct-q4_k_m.gguf`,
                sha256: "626b4a6678b86442240e33df819e00132d3ba7dddfe1cdc4fbb18e0a9615c62d",
            },
        ],
    },
];

/** A company can offer its own choice of models: settings.env, ADDONS_CATALOG=<file with the same list as JSON>. */
function load(): Addon[] {
    const file = process.env.ADDONS_CATALOG;
    if (!file) return BUILT_IN;
    try {
        const list = JSON.parse(fs.readFileSync(file, "utf8")) as Addon[];
        const ok = (f: AddonFile) => /^[\w][\w.-]*\.gguf$/i.test(f.name) && /^[0-9a-f]{64}$/.test(f.sha256) && /^https?:/.test(f.url) && f.bytes > 0;
        if (!Array.isArray(list) || !list.every(a => /^[\w-]+$/.test(a.id) && a.files.some(f => f.role === "model") && a.files.every(ok))) throw new Error("wrong format");
        return list;
    } catch (e: any) {
        console.error(`[Add-ons] ${file} is not used: ${e.message}`);
        return BUILT_IN;
    }
}
export const ADDONS = load();
