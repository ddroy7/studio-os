"""Generate the isolated demo-storage/ tree with small, legitimate sample files.

* PDFs are generated with fpdf2, images with Pillow, spreadsheets with openpyxl.
* DXF and IFC files are genuine (tiny) text-format CAD/BIM files.
* No proprietary binary formats (DWG, RVT, SKP...) are faked by renaming text files.

Usage:  python scripts/make_demo_storage.py [target_dir]
"""
from __future__ import annotations

import sys
from pathlib import Path

from fpdf import FPDF
from openpyxl import Workbook
from PIL import Image, ImageDraw

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "demo-storage"
P = ROOT / "Projects"

SUBFOLDERS = ["00_Administration", "01_Client_Brief", "02_Site_Survey", "03_Concept", "04_Design_Development",
              "05_Working_Drawings", "06_3D_Visualization", "07_Structural_MEP", "08_BOQ", "09_Site_Reports",
              "10_Issued", "11_Photography", "99_Archive"]


def pdf(path: Path, title: str, lines: list[str], drawing: bool = False) -> None:
    doc = FPDF(orientation="L" if drawing else "P", format="A4" if not drawing else "A3")
    doc.add_page()
    doc.set_font("Helvetica", "B", 16)
    doc.cell(0, 10, title, new_x="LMARGIN", new_y="NEXT")
    doc.set_font("Helvetica", "", 10)
    doc.cell(0, 6, "DEMONSTRATION FILE - fictional content generated for Dialogue Studio OS testing", new_x="LMARGIN", new_y="NEXT")
    doc.ln(4)
    for ln in lines:
        doc.multi_cell(0, 6, ln, new_x="LMARGIN", new_y="NEXT")
    if drawing:
        doc.set_draw_color(30, 30, 30)
        x0, y0 = 40, 70
        doc.rect(x0, y0, 220, 140)
        for i in range(1, 6):
            doc.line(x0 + i * 36, y0, x0 + i * 36, y0 + 140)
        doc.line(x0, y0 + 70, x0 + 220, y0 + 70)
        doc.rect(300, 230, 100, 50)
        doc.set_xy(302, 232)
        doc.set_font("Helvetica", "", 8)
        doc.multi_cell(96, 5, f"DIALOGUE STUDIO (DEMO)\n{title}\nScale 1:100\nNot for construction")
    path.parent.mkdir(parents=True, exist_ok=True)
    doc.output(str(path))


def png(path: Path, label: str, color=(225, 223, 218)) -> None:
    img = Image.new("RGB", (640, 420), color)
    d = ImageDraw.Draw(img)
    d.rectangle([40, 40, 600, 380], outline=(40, 40, 40), width=3)
    d.line([40, 260, 600, 260], fill=(40, 40, 40), width=2)
    d.polygon([(120, 260), (320, 110), (520, 260)], outline=(40, 40, 40))
    d.text((52, 392), f"DEMO IMAGE - {label}", fill=(20, 20, 20))
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)


def xlsx(path: Path, rows: list[list]) -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = "BOQ"
    for r in rows:
        ws.append(r)
    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)


def text(path: Path, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(body, encoding="utf-8")


def dxf(path: Path) -> None:
    """Minimal valid ASCII DXF (R12) containing two lines and a circle."""
    ents = []
    for (x1, y1, x2, y2) in [(0, 0, 10000, 0), (10000, 0, 10000, 8000)]:
        ents += ["0", "LINE", "8", "A-WALL", "10", str(x1), "20", str(y1), "30", "0", "11", str(x2), "21", str(y2), "31", "0"]
    ents += ["0", "CIRCLE", "8", "A-COLS", "10", "5000", "20", "4000", "30", "0", "40", "300"]
    body = ["0", "SECTION", "2", "ENTITIES", *ents, "0", "ENDSEC", "0", "EOF"]
    text(path, "\n".join(body) + "\n")


def ifc(path: Path) -> None:
    text(path, """ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('demo.ifc','2026-01-01T00:00:00',('Dialogue Studio OS demo'),('DEMO'),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',$,'DEMO Residential Project',$,$,$,$,$,$);
ENDSEC;
END-ISO-10303-21;
""")


def main() -> None:
    demo = P / "DEMO_Residential_Project"
    for s in SUBFOLDERS:
        (demo / s).mkdir(parents=True, exist_ok=True)
    text(demo / "00_Administration" / "Fee_Notes_CONFIDENTIAL.txt",
         "DEMO - confidential administration note. Employees should not see this folder.\n")
    pdf(demo / "01_Client_Brief" / "Client_Brief_v1.pdf", "Client brief - DEMO Residential Project",
        ["Four-storey family residence (fictional).", "Requirements: 4 bedrooms, rooftop garden, home office.",
         "Budget and client identity are fictional demonstration values."])
    text(demo / "01_Client_Brief" / "Meeting_Notes_01.txt", "Kick-off meeting notes (demo).\n- Confirm site boundary\n- Survey next week\n")
    text(demo / "02_Site_Survey" / "Survey_Points.csv", "point,easting,northing,level\nP1,0.000,0.000,10.250\nP2,24.380,0.000,10.310\nP3,24.380,18.290,10.420\n")
    png(demo / "02_Site_Survey" / "Site_Photo_01.png", "site survey photo")
    pdf(demo / "03_Concept" / "Concept_Presentation_R01.pdf", "Concept presentation R01", ["Massing option A and B (demo)."])
    pdf(demo / "03_Concept" / "Concept_Presentation_R02.pdf", "Concept presentation R02", ["Option B developed (demo)."])
    png(demo / "03_Concept" / "Massing_Sketch.png", "massing sketch", (232, 230, 224))
    dxf(demo / "04_Design_Development" / "DS26D04-AR-A101-Ground_Floor_Plan.dxf")
    ifc(demo / "04_Design_Development" / "DEMO_Residential_Model.ifc")
    for rev in ("R01", "R02"):
        pdf(demo / "05_Working_Drawings" / f"DS26D04-AR-A101-{rev}.pdf", f"A101 Ground floor plan {rev}",
            [f"Revision {rev}. Demonstration drawing."], drawing=True)
    pdf(demo / "05_Working_Drawings" / "DS26D04-AR-A201-R01.pdf", "A201 Front elevation R01", ["Demonstration drawing."], drawing=True)
    pdf(demo / "05_Working_Drawings" / "DS26D04-AR-A301-R01.pdf", "A301 Section A-A R01", ["Demonstration drawing."], drawing=True)
    png(demo / "06_3D_Visualization" / "Exterior_View_01.png", "exterior render placeholder", (210, 210, 205))
    pdf(demo / "07_Structural_MEP" / "Structural_Coordination_Notes.pdf", "Structural coordination notes", ["Column grid confirmed (demo)."])
    xlsx(demo / "08_BOQ" / "BOQ_Draft.xlsx", [["item_code", "description", "unit", "quantity", "estimated_rate"],
                                             ["M-001", "Brick work 250 mm", "cum", 120, 9500],
                                             ["M-002", "Ceramic floor tile 600x600", "sqm", 480, 1450],
                                             ["M-003", "uPVC window", "nos", 24, 18500]])
    text(demo / "09_Site_Reports" / "Site_Visit_Template.txt", "Date:\nVisitor:\nProgress:\nObservations:\nIssues:\n")
    (demo / "10_Issued").mkdir(exist_ok=True)
    png(demo / "11_Photography" / "Progress_Photo_01.png", "progress photo")
    text(demo / "99_Archive" / "README.txt", "Archive folder (demo).\n")

    # Folders for publicly documented projects: placeholder notes only (no project imagery is copied).
    for folder, name in [("2023_Kolpotoru", "Kolpotoru"), ("2025_The_Cozy_Bean", "The Cozy Bean"),
                         ("2026_Dhaka_Club_Competition", "Dhaka Club Limited Architectural Design Competition")]:
        text(P / folder / "README_DEMO.txt",
             f"{name}\nDemo placeholder folder. Real project files are not included in this repository.\n")
    pdf(P / "2025_The_Cozy_Bean" / "Interior_Layout_DEMO_R01.pdf", "The Cozy Bean - demo layout placeholder",
        ["Placeholder document for demonstrating file indexing. Not an actual project drawing."])
    text(P / "2026_Dhaka_Club_Competition" / "Brief_Checklist_DEMO.txt", "Competition checklist placeholder (demo).\n")
    # Unicode / Bangla filename support
    text(P / "DEMO_Residential_Project" / "01_Client_Brief" / "ক্লায়েন্ট_নোট.txt", "বাংলা ফাইলের নাম পরীক্ষা (ডেমো)\n")
    # A folder that should not auto-match any project
    text(P / "Misc_Shared" / "Office_Templates" / "Letterhead_Notes.txt", "Unclassified folder (demo).\n")
    print(f"demo storage written to {ROOT}")


if __name__ == "__main__":
    main()
