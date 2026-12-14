import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function sendCsv(res, filename, columns, rows) {
  const header = columns.map((c) => escapeCsvCell(c.header)).join(',');
  const lines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(row[c.key])).join(',')
  );
  const csv = [header, ...lines].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
  res.send(csv);
}

export async function sendExcel(res, filename, sheetName, columns, rows) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31));
  sheet.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width || 22,
  }));
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0284C7' },
  };
  for (const row of rows) {
    sheet.addRow(row);
  }
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
  await workbook.xlsx.write(res);
  res.end();
}

export function sendPdfTable(res, filename, title, subtitle, columns, rows) {
  const doc = new PDFDocument({ margin: 36, size: 'A4', layout: columns.length > 6 ? 'landscape' : 'portrait' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
  doc.pipe(res);

  doc.fillColor('#0369a1').fontSize(18).text(title, { align: 'left' });
  if (subtitle) {
    doc.fillColor('#475569').fontSize(10).text(subtitle);
  }
  doc.fillColor('#64748b').fontSize(9).text(`Generated: ${new Date().toLocaleString()}`);
  doc.moveDown(1);

  const pageWidth = doc.page.width - 72;
  const colWidth = pageWidth / Math.max(columns.length, 1);

  const drawHeader = (y) => {
    doc.rect(36, y, pageWidth, 22).fill('#0284c7');
    doc.fillColor('#ffffff').fontSize(8.5).font('Helvetica-Bold');
    columns.forEach((col, i) => {
      doc.text(String(col.header).slice(0, 24), 40 + i * colWidth, y + 6, {
        width: colWidth - 8,
        ellipsis: true,
      });
    });
    doc.font('Helvetica');
    return y + 24;
  };

  let y = drawHeader(doc.y);

  rows.forEach((row, idx) => {
    if (y > doc.page.height - 60) {
      doc.addPage();
      y = drawHeader(36);
    }
    if (idx % 2 === 1) {
      doc.rect(36, y - 2, pageWidth, 20).fill('#f8fafc');
    }
    doc.fillColor('#0f172a').fontSize(8);
    columns.forEach((col, i) => {
      const text = row[col.key] === null || row[col.key] === undefined ? '-' : String(row[col.key]);
      doc.text(text, 40 + i * colWidth, y + 3, {
        width: colWidth - 8,
        height: 16,
        ellipsis: true,
      });
    });
    y += 20;
  });

  if (rows.length === 0) {
    doc.fillColor('#64748b').fontSize(10).text('No records matched the selected criteria.', 36, y + 10);
  }

  doc.end();
}
