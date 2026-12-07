const SPREADSHEET_ID = '1qGjGea8cKHfza8-TKSY7KCivIjKYZiRngCgSWeMZ2OA';
const SHEET_NAME = '시트1';
const TARGET_CELL = 'D8';
const TARGET_GID = '0';

interface GvizCell {
  v?: string | number | boolean | null;
  f?: string;
}

interface GvizResponse {
  status?: string;
  table?: {
    rows?: Array<{
      c?: Array<GvizCell | null>;
    }>;
  };
}

/**
 * RFC-4180 compliant CSV parser that preserves newlines inside quoted cells.
 */
export function parseCsv(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentField += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentRow.push(currentField);
        currentField = '';
      } else if (char === '\r' && nextChar === '\n') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
        i++;
      } else if (char === '\n' || char === '\r') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
      } else {
        currentField += char;
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

function normalizeCellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\r\n/g, '\n').trim();
}

async function fetchViaGviz(signal?: AbortSignal): Promise<string | null> {
  const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(
    SHEET_NAME
  )}&range=${TARGET_CELL}&_=${Date.now()}`;

  const response = await fetch(url, {
    cache: 'no-store',
    signal
  });

  if (!response.ok) {
    throw new Error(`GViz request failed with status ${response.status}`);
  }

  const text = await response.text();
  const startIdx = text.indexOf('{');
  const endIdx = text.lastIndexOf('}');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error('Invalid GViz response format');
  }

  const parsed = JSON.parse(text.slice(startIdx, endIdx + 1)) as GvizResponse;
  if (parsed.status !== 'ok') {
    throw new Error(`GViz status error: ${parsed.status ?? 'unknown'}`);
  }

  const cell = parsed.table?.rows?.[0]?.c?.[0];
  const formattedOrRaw = cell?.f ?? cell?.v;
  const normalized = normalizeCellText(formattedOrRaw);

  return normalized || null;
}

async function fetchViaCsvExport(signal?: AbortSignal): Promise<string | null> {
  const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/export?format=csv&gid=${TARGET_GID}&_=${Date.now()}`;

  const response = await fetch(url, {
    cache: 'no-store',
    signal
  });

  if (!response.ok) {
    throw new Error(`CSV export failed with status ${response.status}`);
  }

  const csvText = await response.text();
  const rows = parseCsv(csvText);
  // D8 => row index 7 (8th row), column index 3 (4th column 'D')
  const normalized = normalizeCellText(rows[7]?.[3]);

  return normalized || null;
}

export async function fetchCourseScheduleFromSheet(signal?: AbortSignal): Promise<string | null> {
  try {
    const gvizValue = await fetchViaGviz(signal);
    if (gvizValue) return gvizValue;
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }

  try {
    return await fetchViaCsvExport(signal);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return null;
  }
}
