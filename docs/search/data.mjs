/** The papers and the sample invoices of docs/SEARCH.md and docs/search/index.html. Change them here, then run make.mjs. */
const A = "https://arxiv.org/abs/";
export const PAPERS = [
    { id: "m3", key: "chen2024m3", authors: ["Jianlv Chen", "Shitao Xiao", "Peitian Zhang", "Kun Luo", "Defu Lian", "Zheng Liu"], year: 2024, title: "M3-Embedding: Multi-Linguality, Multi-Functionality, Multi-Granularity Text Embeddings Through Self-Knowledge Distillation", venue: "arXiv:2402.03216", url: A + "2402.03216", use: "The model that makes our vectors. One space for more than 100 languages" },
    { id: "beir", key: "thakur2021beir", authors: ["Nandan Thakur", "Nils Reimers", "Andreas Rücklé", "Abhishek Srivastava", "Iryna Gurevych"], year: 2021, title: "BEIR: A Heterogeneous Benchmark for Zero-shot Evaluation of Information Retrieval Models", venue: "NeurIPS Datasets and Benchmarks Track", url: A + "2104.08663", use: "Why we search by words first: vectors alone often lose against words on data they were not trained for" },
    { id: "fusion", key: "bruch2023fusion", authors: ["Sebastian Bruch", "Siyu Gai", "Amir Ingber"], year: 2023, title: "An Analysis of Fusion Functions for Hybrid Retrieval", venue: "ACM Transactions on Information Systems 42(1)", doi: "10.1145/3596512", use: "How to join word and vector results. A weighted sum of the scores did better than RRF" },
    { id: "rrf", key: "cormack2009rrf", authors: ["Gordon V. Cormack", "Charles L. A. Clarke", "Stefan Buettcher"], year: 2009, title: "Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank Learning Methods", venue: "SIGIR, pp. 758–759", doi: "10.1145/1571941.1572114", use: "The common way to join two ranked lists. We don't use it" },
    { id: "fvs", key: "chronis2025filtered", authors: ["Yannis Chronis", "Helena Caminal", "Yannis Papakonstantinou", "Fatma Özcan", "Anastasia Ailamaki"], year: 2025, title: "Filtered Vector Search: State-of-the-art and Research Opportunities", venue: "PVLDB 18(12), p. 5488", url: "https://www.vldb.org/pvldb/vol18/p5488-caminal.pdf", use: "Vector search together with fixed conditions, such as a date" },
    { id: "vdbms", key: "pan2023survey", authors: ["James Jie Pan", "Jianguo Wang", "Guoliang Li"], year: 2023, title: "Survey of Vector Database Management Systems", venue: "arXiv:2310.14021", url: A + "2310.14021", use: "Why an ordinary table is enough: with a similarity function, SQL can already do an exact search" },
    { id: "cup", key: "papantoniou2026cup", authors: ["Katerina Papantoniou", "Panagiotis Papadakos", "Theodore Patkos", "Dimitris Garefalakis", "Nikos Vardakis", "Dimitris Plexousakis"], year: 2026, title: "A Comparative Evaluation of Embeddings and LLMs in a Greek Book Publisher Setting - The CUP Dataset", venue: "SETN 2026, arXiv:2607.21274", url: A + "2607.21274", use: "The closest study for Greek. It tests bge-m3, too" },
    { id: "linkage", key: "alves2025linkage", authors: ["Andre Luiz Firmino Alves", "Claudio de Souza Baptista", "Jose Itallo Martins Silva Diniz", "Francisco Igor de Lima Mendes", "Mateus Queiroz Cunha"], year: 2025, title: "An Approach for Product Record Linkage Using Cross-Lingual Learning and Large Language Models", venue: "ICEIS 2025, vol. 1, pp. 63–74", doi: "10.5220/0013285000003929", use: "Product descriptions of 6.6 million e-invoice records, in Portuguese" },
    { id: "lines", key: "maurya2020lines", authors: ["Chandresh Kumar Maurya", "Neelamadhav Gantayat", "Sampath Dechu", "Tomas Horvath"], year: 2020, title: "Online Similarity Learning with Feedback for Invoice Line Item Matching", venue: "arXiv:2001.00288", url: A + "2001.00288", use: "Matching invoice lines with orders, and learning from the clerk's choices" },
    { id: "orpheas", key: "livieris2026orpheas", authors: ["Ioannis E. Livieris", "Athanasios Koursaris", "Alexandra Apostolopoulou", "Konstantinos Kanaris", "Dimitris Tsakalidis", "George Domalis"], year: 2026, title: "ORPHEAS: A Cross-Lingual Greek-English Embedding Model for Retrieval-Augmented Generation", venue: "arXiv:2604.20666", url: A + "2604.20666", use: "What training for Greek and English can add" },
    { id: "zerorag", key: "neague2026zerorag", authors: ["Petru Neague", "Quinten Stokkink", "Martijn de Vos", "Rafael Pires", "Mathis Randl", "Anne-Marie Kermarrec", "Johan Pouwelse"], year: 2026, title: "ZeroRAG: Adaptive Semantic Peer Routing for Decentralized Retrieval-Augmented Generation", venue: "Middleware 2026", doi: "10.1145/3801927.3858412", use: "The other way to search many computers: the question travels, not the documents" },
    { id: "inversion", key: "morris2023inversion", authors: ["John X. Morris", "Volodymyr Kuleshov", "Vitaly Shmatikov", "Alexander M. Rush"], year: 2023, title: "Text Embeddings Reveal (Almost) As Much As Text", venue: "EMNLP 2023, pp. 12448–12460", doi: "10.18653/v1/2023.emnlp-main.765", use: "Why vectors need the same protection as the text" },
];

const doc = (number, date, supplier, location, total, ...lines) => ({ number, mark: null, supplier, customer: null, vats: [], date, amounts: [total], location, file: null, status: null, uploader: null, lines: lines.map((description, i) => ({ n: i + 1, code: null, erpCode: null, description })) });
/** Invented. */
export const DOCS = [
    doc("Α 40", "2026-01-26", "ΓΡΑΦΙΚΗ ΔΕΙΓΜΑ ΑΕ", "Αθήνα", 1512, "Χαρτί Α4 80gr λευκό", "Μελάνι μαύρο εκτυπωτή"),
    doc("INV-1540", "2026-03-11", "Demo Supplies Ltd", "Αθήνα", 340.5, "Copy paper A4 white"),
    doc("Β 217", "2025-10-02", "ΓΡΑΦΙΚΗ ΔΕΙΓΜΑ ΑΕ", "Αθήνα", 96.2, "Χαρτί φωτοτυπικό Α3"),
    doc("ΤΠΥ 8", "2026-02-28", "ΜΕΛΕΤΗΤΙΚΗ ΔΟΚΙΜΗ ΕΕ", "Αθήνα", 1512, "Συμμετοχή σε ερευνητικό πρόγραμμα"),
    doc("Κ 1540", "2026-05-06", "ΥΓΙΕΙΝΗ ΔΟΚΙΜΗ ΟΕ", "Πάτρα", 74.4, "Χλώριο 5L", "Σαπούνι χεριών"),
    doc("Θ 12", "2026-06-15", "ΟΙΚΙΑΚΗ ΔΕΙΓΜΑ ΑΕ", "Θεσσαλονίκη", 349.99, "Φούρνος εντοιχιζόμενος λευκός"),
];
export const HERE = "Αθήνα";

/** Vectors made by hand, only for the page: how much a word has of each meaning. Key: the start of the word as plain() writes it. */
export const MEANINGS = ["paper", "printing", "cleaning", "research", "kitchen", "white", "size"];
export const WORDS = {
    "χαρτι": [9, 3, 0, 0, 0, 0, 0], "paper": [9, 3, 0, 0, 0, 0, 0], "φυλλα": [8, 3, 0, 0, 0, 0, 0], "sheets": [8, 3, 0, 0, 0, 0, 0], "φωτοτυπικ": [4, 6, 0, 0, 0, 0, 0], "copy": [3, 6, 0, 0, 0, 0, 0],
    "μελανι": [1, 9, 0, 0, 0, 0, 0], "ink": [1, 9, 0, 0, 0, 0, 0], "toner": [1, 9, 0, 0, 0, 0, 0], "εκτυπωτ": [2, 8, 0, 0, 0, 0, 0], "printer": [2, 8, 0, 0, 0, 0, 0],
    "χλωρι": [0, 0, 9, 0, 0, 1, 0], "σαπουν": [0, 0, 9, 0, 0, 0, 0], "χερι": [0, 0, 4, 0, 0, 0, 0], "καθαριστικ": [0, 0, 9, 0, 1, 0, 0], "cleaning": [0, 0, 9, 0, 1, 0, 0], "bleach": [0, 0, 9, 0, 0, 1, 0], "soap": [0, 0, 9, 0, 0, 0, 0],
    "ερευν": [0, 0, 0, 9, 0, 0, 0], "research": [0, 0, 0, 9, 0, 0, 0], "προγραμμ": [0, 0, 0, 6, 0, 0, 0], "project": [0, 0, 0, 6, 0, 0, 0], "συμμετοχ": [0, 0, 0, 4, 0, 0, 0],
    "φουρν": [0, 0, 0, 0, 9, 0, 0], "oven": [0, 0, 0, 0, 9, 0, 0], "εντοιχ": [0, 0, 0, 0, 5, 0, 0], "κουζιν": [0, 0, 1, 0, 9, 0, 0], "kitchen": [0, 0, 1, 0, 9, 0, 0],
    "λευκ": [0, 0, 0, 0, 0, 5, 0], "white": [0, 0, 0, 0, 0, 5, 0], "α4": [2, 0, 0, 0, 0, 0, 4], "α3": [2, 0, 0, 0, 0, 0, 4],
};
export const EXAMPLES = [["paper 2026", "Another language, one year"], ["χαρτί", "A word"], ["Α 40", "A number"], ["1512", "An amount"], ["cleaning", "A group of products"], ["oven", "Another location"], ["1540", "Two numbers"], ["bicycle", "Nothing"]];

/** Papantoniou et al. 2026, table 2: 868 book records, 104 questions. */
export const CUP = { "Right one first (Hits@1)": [["Words (BM25)", .567], ["bge-m3 alone", .596], ["Best model for Greek only", .423], ["Best single model", .663], ["Words and vectors", .740]], "Order of the first 9 (nDCG@9)": [["Words (BM25)", .544], ["bge-m3 alone", .520], ["Best model for Greek only", .372], ["Best single model", .582], ["Words and vectors", .673]] };
