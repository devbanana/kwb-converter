// ES module wrapper for the official jszip 3.10.1 browser build, which sets
// globalThis.JSZip when loaded. The page maps "jszip" here with an import map;
// Node resolves "jszip" from node_modules instead.
import "./jszip.min.js";
export default globalThis.JSZip;
