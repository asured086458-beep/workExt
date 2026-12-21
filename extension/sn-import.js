// Read only the XLSX parts needed for the first worksheet.
async function openWorkbook(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error("请选择 10 MB 以内的表格。");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const u16 = offset => view.getUint16(offset, true);
  const u32 = offset => view.getUint32(offset, true);
  const decoder = new TextDecoder();
  const invalid = new Error("无法读取表格，请另存为未加密的 .xlsx 文件。");
  let end = bytes.length - 22;
  while (end >= 0 && u32(end) !== 0x06054b50) end--;
  if (end < 0) throw invalid;
  const entries = new Map();
  let pos = u32(end + 16);
  for (let i = 0; i < u16(end + 10); i++) {
    if (u32(pos) !== 0x02014b50) throw invalid;
    const next = pos + 46 + u16(pos + 28);
    entries.set(decoder.decode(bytes.subarray(pos + 46, next)), pos);
    pos = next + u16(pos + 30) + u16(pos + 32);
  }
  return async (path, optional = false) => {
    const entry = entries.get(path);
    if (entry === undefined && optional) return null;
    if (entry === undefined || u16(entry + 8) & 1) throw invalid;
    const method = u16(entry + 10);
    const local = u32(entry + 42);
    if (u32(local) !== 0x04034b50 || ![0, 8].includes(method)) throw invalid;
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    let stream = file.slice(start, start + u32(entry + 20)).stream();
    if (method === 8) stream = stream.pipeThrough(new DecompressionStream("deflate-raw"));
    let size = 0;
    const chunks = [];
    const reader = stream.getReader();
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      size += chunk.length;
      if (size > 16 * 1024 * 1024) throw new Error("工作表过大，请精简后再导入。");
      chunks.push(chunk);
    }
    if (size !== u32(entry + 24)) throw invalid;
    const xml = await new Blob(chunks).text();
    if (xml.includes("<!DOCTYPE")) throw invalid;
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror")) throw invalid;
    return doc;
  };
}

export async function readSnTable(file) {
  const read = await openWorkbook(file);
  const workbook = await read("xl/workbook.xml");
  const rels = await read("xl/_rels/workbook.xml.rels");
  const id = workbook.querySelector("sheets > sheet")?.getAttribute("r:id");
  const target = [...rels.querySelectorAll("Relationship")]
    .find(rel => rel.getAttribute("Id") === id)?.getAttribute("Target");
  if (!target) throw new Error("未找到第一张工作表。");
  const sheet = await read(target.startsWith("/") ? target.slice(1) : "xl/" + target);
  const strings = await read("xl/sharedStrings.xml", true);
  const text = node => [...node.querySelectorAll("t")].map(t => t.textContent).join("");
  const shared = strings ? [...strings.querySelectorAll("si")].map(text) : [];
  function value(cell) {
    if (!cell) return "";
    const type = cell.getAttribute("t");
    const raw = cell.querySelector("v")?.textContent || "";
    if (type === "s") return (shared[raw] || "").trim();
    if (type === "inlineStr") return text(cell).trim();
    if (type === "e") throw new Error("表格存在错误值，请检查 " + cell.getAttribute("r"));
    return raw.trim();
  }
  const result = new Map();
  let snCol, uuidCol;
  for (const row of sheet.querySelectorAll("sheetData > row")) {
    const cells = new Map([...row.querySelectorAll("c")].map(c => [c.getAttribute("r").replace(/\d+$/, ""), c]));
    if (!snCol) {
      const headers = [...cells].map(([col, cell]) => [col, value(cell).toUpperCase()]);
      if (!headers.some(([, name]) => name)) continue;
      snCol = headers.find(([, name]) => name === "SN")?.[0];
      uuidCol = headers.find(([, name]) => name === "UUID")?.[0];
      if (!snCol || !uuidCol) throw new Error("第一张工作表的表头需包含 SN 和 UUID 两列。");
      continue;
    }
    const sn = value(cells.get(snCol)).toUpperCase();
    const uuid = value(cells.get(uuidCol));
    if (!sn && !uuid) continue;
    const where = "第 " + row.getAttribute("r") + " 行";
    if (!sn || !uuid) throw new Error(where + "缺少 SN 或 UUID。");
    if (result.has(sn) && result.get(sn) !== uuid) throw new Error(where + "的 SN 对应多个 UUID，请核对。");
    result.set(sn, uuid);
  }
  if (!result.size) throw new Error("表格中没有有效的 SN 和 UUID。");
  return [...result];
}
