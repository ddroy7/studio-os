"""PDF rendering with fpdf2 (pure Python, offline). Uses a bundled Unicode TTF when present."""
from __future__ import annotations

from datetime import datetime
from pathlib import Path

from fpdf import FPDF
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import bundle_root
from ..models import Project, Transmittal, TransmittalDocument
from ..services.common import all_settings, user_label


def _font(pdf: FPDF) -> str:
    """Register a Unicode font if one is bundled (brand/fonts/*.ttf); fall back to Helvetica (Latin-1)."""
    fdir = bundle_root() / "brand" / "fonts"
    reg = fdir / "NotoSans-Regular.ttf"
    bold = fdir / "NotoSans-Bold.ttf"
    if reg.exists():
        pdf.add_font("Noto", "", str(reg))
        pdf.add_font("Noto", "B", str(bold if bold.exists() else reg))
        return "Noto"
    return "Helvetica"


def _safe(text: str, family: str) -> str:
    if family != "Helvetica":
        return text
    return (text or "").encode("latin-1", "replace").decode("latin-1")


class DocPDF(FPDF):
    def __init__(self, company: str, title: str, orientation: str = "P"):
        super().__init__(orientation=orientation, unit="mm", format="A4")
        self.company, self.doc_title = company, title
        self.set_auto_page_break(True, 15)
        self.family = _font(self)
        self.set_margins(15, 15, 15)

    def header(self):
        self.set_font(self.family, "B", 11)
        self.cell(0, 6, _safe(self.company.upper(), self.family), new_x="LMARGIN", new_y="NEXT")
        self.set_font(self.family, "", 8)
        self.set_text_color(90, 90, 90)
        self.cell(0, 4, _safe(self.doc_title, self.family), new_x="LMARGIN", new_y="NEXT")
        self.set_text_color(0, 0, 0)
        self.set_draw_color(30, 30, 30)
        self.line(self.l_margin, self.get_y() + 1, self.w - self.r_margin, self.get_y() + 1)
        self.ln(4)

    def footer(self):
        self.set_y(-12)
        self.set_font(self.family, "", 7)
        self.set_text_color(120, 120, 120)
        self.cell(0, 5, _safe(f"Generated {datetime.now():%d %b %Y %H:%M} · Dialogue Studio OS · page {self.page_no()}", self.family),
                  align="R")

    def kv(self, k: str, v: str, w: float = 40):
        self.set_font(self.family, "B", 8)
        self.cell(w, 5, _safe(k, self.family))
        self.set_font(self.family, "", 8)
        self.multi_cell(0, 5, _safe(v or "-", self.family), new_x="LMARGIN", new_y="NEXT")

    def table(self, cols: list[str], rows: list[list], widths: list[float] | None = None):
        avail = self.w - self.l_margin - self.r_margin
        widths = widths or [avail / len(cols)] * len(cols)
        self.set_font(self.family, "B", 7.5)
        self.set_fill_color(240, 240, 238)
        for c, w in zip(cols, widths):
            self.cell(w, 6, _safe(str(c), self.family), border=1, fill=True)
        self.ln()
        self.set_font(self.family, "", 7.5)
        for r in rows:
            if self.get_y() > self.h - 20:
                self.add_page()
            for v, w in zip(r, widths):
                s = "" if v is None else str(v)
                maxc = max(4, int(w / 1.6))
                self.cell(w, 5.5, _safe(s if len(s) <= maxc else s[: maxc - 1] + "…", self.family), border=1)
            self.ln()


def table_pdf(db: Session, title: str, cols: list[str], rows: list[list]) -> bytes:
    st = all_settings(db)
    pdf = DocPDF(st["company_name"], title, orientation="L" if len(cols) > 6 else "P")
    pdf.add_page()
    pdf.set_font(pdf.family, "B", 13)
    pdf.cell(0, 8, _safe(title, pdf.family), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)
    pdf.table(cols, rows)
    return bytes(pdf.output())


def transmittal_pdf(db: Session, t: Transmittal) -> bytes:
    st = all_settings(db)
    pr = db.get(Project, t.project_id)
    pdf = DocPDF(st["company_name"], "Document transmittal")
    pdf.add_page()
    pdf.set_font(pdf.family, "B", 14)
    pdf.cell(0, 8, _safe(f"TRANSMITTAL {t.number}", pdf.family), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)
    pdf.kv("Project", f"{pr.code} — {pr.name}" if pr else "")
    pdf.kv("Date", t.issue_date.strftime("%d %b %Y") if t.issue_date else "")
    pdf.kv("To", ", ".join(x for x in [t.recipient_name, t.organization] if x))
    pdf.kv("Contact", t.recipient_contact)
    pdf.kv("From", f"{user_label(db, t.sender_id)}, {st['company_name']}")
    pdf.kv("Subject", t.subject)
    pdf.kv("Issue purpose", t.purpose.replace("_", " ").title())
    pdf.kv("Status", t.status.replace("_", " ").title())
    if t.approved_by:
        pdf.kv("Approved by", f"{user_label(db, t.approved_by)} on {t.approved_at:%d %b %Y}")
    if t.delivery_method:
        pdf.kv("Delivery", f"{t.delivery_method} {t.delivered_at:%d %b %Y}" if t.delivered_at else t.delivery_method)
    pdf.ln(3)
    docs = list(db.execute(select(TransmittalDocument).where(TransmittalDocument.transmittal_id == t.id)).scalars())
    rows = []
    from ..models import FileVersion

    for i, d in enumerate(docs, 1):
        v = db.get(FileVersion, d.snapshot_version_id) if d.snapshot_version_id else None
        rows.append([i, d.drawing_number, d.title, d.revision, d.file_format, d.copies, (v.sha256[:12] if v else ""), d.remarks])
    pdf.table(["#", "Drawing no.", "Title", "Rev", "Format", "Copies", "SHA-256 (12)", "Remarks"], rows,
              [8, 28, 58, 12, 16, 13, 25, 20])
    pdf.ln(4)
    pdf.kv("Remarks", t.remarks)
    pdf.ln(10)
    pdf.set_font(pdf.family, "", 8)
    pdf.cell(90, 5, "Issued by: ______________________")
    pdf.cell(0, 5, "Received by: ______________________", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)
    pdf.set_font(pdf.family, "", 6.5)
    pdf.set_text_color(110, 110, 110)
    pdf.multi_cell(0, 4, _safe("This transmittal records the documents listed above. Delivery is recorded manually; "
                               "Dialogue Studio OS does not send email.", pdf.family))
    return bytes(pdf.output())
