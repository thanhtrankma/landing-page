// Reads a guest list file in the browser (Excel .xlsx, .csv or plain text) into rows for "Thêm khách".
// A header row is recognised by its titles (Tên ghi thiệp / Tên gợi nhớ / Bên / Nhóm / Lời mời / Số người, with or without accents);
// without one, the first column is the guest's name.

import { xlsxBlob } from "../xlsx-write";
import type { Side } from "./types";

export type ImportRow = { name: string; nickname: string; group: string; greeting: string; maxPeople: number | null; side: Side | null };

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const COLUMNS: [keyof ImportRow, RegExp][] = [
  ["nickname", /^ten (goi nho|goi|rieng|noi bo)|^biet danh|^ghi chu|^nickname$|^note$/],
  ["name", /^(ho )?(va )?ten( khach( moi)?| hien thi| tren thiep| ghi (tren )?thiep| in thiep)?$|^khach( moi)?$|^danh xung$|^name$|^guest( name)?$/],
  ["group", /^nhom|^ban( so)?$|^group$|^table$/],
  ["greeting", /^loi (moi|chao)|^greeting$|^message$/],
  ["maxPeople", /^so (nguoi|luong|khach)|^toi da|^max/],
  ["side", /^ben( nao)?$|^nha( trai| gai)?$|^khach (ben|nha)|^side$/],
];

type Cell = string | number | boolean | Date | null | undefined;

function toRows(table: Cell[][]): ImportRow[] {
  const cells = table.map((r) => r.map((c) => (c == null ? "" : c instanceof Date ? c.toLocaleDateString("vi-VN") : String(c)).replace(/\s+/g, " ").trim()));
  const rows = cells.filter((r) => r.some(Boolean));
  if (!rows.length) return [];
  const map: Partial<Record<keyof ImportRow, number>> = {};
  rows[0].forEach((title, i) => {
    const hit = COLUMNS.find(([key, re]) => map[key] === undefined && re.test(fold(title)));
    if (hit) map[hit[0]] = i;
  });
  const hasHeader = map.name !== undefined;
  const nameAt = map.name ?? 0;
  return (hasHeader ? rows.slice(1) : rows)
    .map((r) => {
      const max = Number.parseInt(r[map.maxPeople ?? -1] ?? "", 10);
      // "Nhà trai" / "trai" / "chú rể" → groom's side; "Nhà gái" / "gái" / "cô dâu" → bride's; anything else: none.
      const sideCell = hasHeader ? fold(r[map.side ?? -1] ?? "") : "";
      const side: Side | null = /\btrai\b|chu re|groom/.test(sideCell) ? "trai" : /\bgai\b|co dau|bride/.test(sideCell) ? "gai" : null;
      return {
        name: (r[nameAt] ?? "").slice(0, 80),
        nickname: hasHeader ? (r[map.nickname ?? -1] ?? "").slice(0, 80) : "",
        group: hasHeader ? (r[map.group ?? -1] ?? "").slice(0, 60) : "",
        greeting: hasHeader ? (r[map.greeting ?? -1] ?? "").slice(0, 200) : "",
        maxPeople: Number.isFinite(max) && max > 0 ? Math.min(max, 20) : null,
        side,
      };
    })
    .filter((r) => r.name);
}

/** RFC 4180-ish CSV with the delimiter guessed from the first line (Excel in Vietnamese locales uses ";"). */
function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = [",", ";", "\t"].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  out.push(row);
  return out;
}

export const GUEST_FILE_ACCEPT = ".xlsx,.csv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function readGuestFile(file: File): Promise<ImportRow[]> {
  const ext = file.name.toLowerCase().split(".").pop();
  if (file.size > 5 * 1024 * 1024) throw new Error("File quá lớn (tối đa 5MB).");
  if (ext === "xls") throw new Error("Hãy lưu file Excel dạng .xlsx (File → Save As → Excel Workbook) rồi tải lại.");
  if (ext === "xlsx") {
    const { readSheet } = await import("read-excel-file/browser");
    return toRows((await readSheet(file)) as Cell[][]);
  }
  const text = (await file.text()).replace(/^﻿/, "");
  return toRows(ext === "csv" ? parseCsv(text) : text.split(/\r?\n/).map((l) => (l.includes("\t") || l.includes(";") ? parseCsv(l)[0] : [l])));
}

/** The columns of the guest list template, in order (the import also accepts them in any order). */
export const GUEST_TEMPLATE_COLUMNS = ["Tên ghi thiệp", "Tên gợi nhớ", "Bên", "Nhóm", "Lời mời riêng", "Số người"];

/** A ready-to-fill Excel file: one column per field, a drop-down for "Bên", and a sheet that explains each column. */
export function guestTemplateXlsx() {
  return xlsxBlob([
    {
      name: "Danh sách khách",
      widths: [28, 24, 12, 22, 44, 11],
      lists: [{ col: 2, options: ["Nhà trai", "Nhà gái"] }],
      rows: [
        GUEST_TEMPLATE_COLUMNS,
        ["Anh Trọng", "Trọng lớp 12A", "Nhà trai", "Bạn chú rể", "", 2],
        ["Gia đình chú Năm", "Chú Năm ở Kiến An", "Nhà gái", "Họ hàng nhà gái", "Tới dự bữa cơm thân mật cùng gia đình", 4],
        ["Chị Lan & anh Hùng", "", "", "Đồng nghiệp", "", null],
      ],
    },
    {
      name: "Hướng dẫn",
      widths: [18, 80],
      wrap: true,
      rows: [
        ["Cột", "Cách điền"],
        ["Tên ghi thiệp", "Bắt buộc. Tên in trên thiệp ở dòng \"Trân trọng kính mời\", VD: Anh Tuấn & Chị Hà."],
        ["Tên gợi nhớ", "Không bắt buộc. Chỉ bạn thấy, để dễ nhận ra khách trong danh sách, VD: Tuấn lớp 12A."],
        ["Bên", "Chọn Nhà trai hoặc Nhà gái. Để trống nếu là khách chung của cả hai bên. Khách mỗi bên chỉ thấy sự kiện và số tài khoản của bên mình."],
        ["Nhóm", "Không bắt buộc. Nhóm chưa có sẽ được tạo tự động, VD: Bạn chú rể, Họ hàng nhà gái."],
        ["Lời mời riêng", "Không bắt buộc. Câu mời riêng cho khách này, hiện thay cho câu mời chung."],
        ["Số người", "Không bắt buộc. Số người tối đa khách được đăng ký đi cùng (1–20)."],
        ["", "Xoá 3 dòng ví dụ ở sheet \"Danh sách khách\" rồi điền khách của bạn, mỗi khách một dòng. Lưu file rồi bấm \"Tải file danh sách\" để nhập."],
      ],
    },
  ]);
}
