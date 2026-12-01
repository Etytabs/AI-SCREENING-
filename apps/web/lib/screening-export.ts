import columns from "./ncst-screening-columns.json";
import type { ApplicationRow } from "./types";

const reviewOptions = '"Pending review,Yes,No,N/A"';

export async function exportScreeningWorkbook(reference: string, applications: ApplicationRow[]) {
  const { Workbook } = await import("exceljs");
  const workbook = new Workbook();

  for (const [name, checklist] of Object.entries(columns)) {
    const summary = {
      DOCUMENTS: ["Automated completeness", "Uploaded files"],
      ELIGIBILITY: ["Automated eligibility", "Requested currency"],
      INTEGRITY: ["Automated duplication signal", "Automated text similarity signal", "Human review progress"],
    }[name as keyof typeof columns];
    const headers = ["Application reference", ...checklist.slice(1), "Proposal title", ...summary, "Application ID", "Data origin"];
    const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", xSplit: 1, ySplit: 2 }] });
    const lastChecklistColumn = checklist.length;
    sheet.mergeCells(1, 2, 1, lastChecklistColumn);
    sheet.mergeCells(1, lastChecklistColumn + 1, 1, headers.length);
    sheet.getCell("A1").value = "NCST screening";
    sheet.getCell("B1").value = name === "INTEGRITY"
      ? "Manual review • Choose Yes only for a confirmed issue and record the supporting evidence"
      : "Manual review • Choose Yes, No or N/A after checking each item";
    sheet.getCell(1, lastChecklistColumn + 1).value = "Application details and automated screening signals";
    sheet.getRow(1).height = 24;
    sheet.getRow(1).font = { bold: true, color: { argb: "FF073740" } };
    const header = sheet.addRow(headers);
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.alignment = { wrapText: true, vertical: "middle" };
    header.height = 60;
    header.eachCell((cell, column) => {
      cell.fill = {
        type: "pattern", pattern: "solid",
        fgColor: { argb: column > 1 && column <= lastChecklistColumn ? "FF086772" : "FF073740" },
      };
    });
    sheet.columns.forEach((column, index) => {
      column.width = /evidence|case notes|uploaded files|proposal title/i.test(headers[index]) ? 42 : index === 0 ? 24 : 27;
    });
    sheet.autoFilter = { from: { row: 2, column: 1 }, to: { row: applications.length + 2, column: headers.length } };

    for (const application of applications) {
      const row = sheet.addRow([application.application_reference]);
      const lastReviewColumn = { DOCUMENTS: 22, ELIGIBILITY: 17, INTEGRITY: 6 }[name as keyof typeof columns];
      for (let column = 2; column <= lastReviewColumn; column++) {
        const cell = row.getCell(column);
        cell.value = "Pending review";
        cell.dataValidation = {
          type: "list", formulae: [reviewOptions], allowBlank: false,
          showErrorMessage: true, errorStyle: "stop", errorTitle: "Choose a review status",
          error: "Select Pending review, Yes, No or N/A.",
        };
      }
      for (let column = 1; column <= headers.length; column++) {
        const cell = row.getCell(column);
        cell.alignment = { wrapText: true, vertical: "top" };
        cell.fill = {
          type: "pattern", pattern: "solid",
          fgColor: { argb: column >= 2 && column <= lastChecklistColumn ? "FFFFF6DF" : "FFF0F6F8" },
        };
      }
      if (name === "ELIGIBILITY") {
        const amount = row.getCell(checklist.indexOf("18. Requested budget (Frw)") + 1);
        if (application.currency === "RWF") amount.value = application.requested_amount;
        amount.numFmt = "#,##0.00";
        row.getCell("T").value = { formula: `IF(AND(ISNUMBER(R${row.number}),ISNUMBER(S${row.number}),S${row.number}>0),R${row.number}/S${row.number},"")` };
        row.getCell("T").numFmt = "0.0%";
      }
      const values = name === "DOCUMENTS" ? [application.completeness, application.document_names.join(", ")]
        : name === "ELIGIBILITY" ? [application.eligibility, application.currency]
        : [application.duplication, application.text_similarity, application.review_progress];
      [application.title, ...values, application.id, application.data_origin].forEach((value, index) => {
        row.getCell(checklist.length + index + 1).value = value;
      });
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${reference.replace(/[^a-zA-Z0-9_-]/g, "-")}-screening.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
