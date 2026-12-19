// Quote every column and keep untrusted log fields from becoming spreadsheet formulas.
function csvLine(values) {
  return values.map(value => {
    let field = String(value ?? "");
    if (/^[\s\u0000-\u001f]*[=+@-]/.test(field) || /^[\t\r\n]/.test(field)) field = "'" + field;
    return '"' + field.replaceAll('"', '""') + '"';
  }).join(",") + "\r\n";
}

export function logFilename(dc, deviceId, range) {
  const device = deviceId.replace(/[^a-z0-9_-]/gi, "_").slice(0, 64) || "logs";
  const stamp = value => value.replace(/[-:]/g, "").replace(" ", "_");
  return ["tuya", dc.id, device, stamp(range.startText), stamp(range.endText)].join("_") + ".csv";
}

// Keep only serialized page chunks. Page numbers alone are unreliable during a re-render.
export async function collectLogCsv({ readPage, signal, range, deviceId, dc, progress }) {
  const chunks = ["\uFEFF"];
  let headers, sequence = 0, pages = 0, count = 0;
  while (true) {
    signal.throwIfAborted();
    const page = await readPage(sequence);
    signal.throwIfAborted();
    if (page?.loginRequired) throw new Error("登录已失效，请登录涂鸦后重新下载。");
    if (page?.error) throw new Error(page.error);
    if (!page?.rows) throw new Error("读取日志超时，请检查日志页面后重新下载。");
    if (!page.rows.length) {
      if (page.hasNext) throw new Error("当前日志页为空，无法确认分页是否完整。");
      break;
    }
    if (!headers) {
      headers = page.headers;
      chunks.push(csvLine(["数据中心", "设备 ID", ...headers]));
    } else if (JSON.stringify(page.headers) !== JSON.stringify(headers)) {
      throw new Error("日志表头发生变化，已停止下载。");
    }
    let chunk = "";
    for (const { number, time, cells } of page.rows) {
      if (number !== sequence + 1 || cells.length !== headers.length) {
        throw new Error("日志序号不连续或列数异常，已停止下载，请重新查询。");
      }
      sequence = number;
      const stamp = time.trim().replaceAll("/", "-").replace(/\s+/g, " ");
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(stamp)) {
        throw new Error("无法识别日志时间，已停止下载。");
      }
      // The picker is second-precision. Include all milliseconds of the last second.
      if (stamp.slice(0, 19) < range.startText || stamp.slice(0, 19) > range.endText) continue;
      chunk += csvLine([dc.label, deviceId, ...cells]);
      count++;
    }
    chunks.push(chunk);
    progress(++pages, count);
    if (!page.hasNext) break;
  }
  return { count, pages, file: count ? new Blob(chunks, { type: "text/csv;charset=utf-8" }) : null };
}
