"""Exportiert die Markdown-Funktionsmatrix nach Excel. Benötigt openpyxl."""

import argparse
from collections import Counter
from pathlib import Path
import re
from textwrap import wrap

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.hyperlink import Hyperlink


DOCS = Path(__file__).resolve().parents[1] / "docs"
STATUS = {
    "G": ("✓", "Vorhanden und funktionsfähig", "DCFCE7", "166534"),
    "O": ("✓", "Vorhanden mit Problemen", "FFEDD5", "9A3412"),
    "R": ("✗", "Fehlt, ist vorgesehen", "FEE2E2", "991B1B"),
    "B": ("✗", "Fehlt planmäßig", "DBEAFE", "1E40AF"),
    "?": ("?", "Nicht prüfbar", "E5E7EB", "374151"),
}
HEADING = re.compile(r"^#{1,6}\s+(.+?)\s*#*\s*$")
VERSIONS_HEADER = ("Spalte", "Paket / Variante", "Aktuelle Nummer")


def split_row(line):
    parts = re.split(r"(?<!\\)\|", line.strip())
    if not parts[0]:
        parts.pop(0)
    if parts and not parts[-1]:
        parts.pop()
    return [part.strip().replace(r"\|", "|") for part in parts]


def plain(text):
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    return text.replace("`", "").replace("**", "").removeprefix("- ")


def read_matrix(markdown):
    lines = markdown.splitlines()
    sections = []
    context = []
    versions = {}
    heading = None
    index = 0
    while index < len(lines):
        line = lines[index]
        index += 1
        match = HEADING.match(line)
        if match:
            heading = match[1]
            continue
        if not sections and re.match(r"^(Stand\b|Quelle\b|Versionsquelle\b)", plain(line), re.I):
            context.append(plain(line))
        if "|" not in line:
            continue
        columns = split_row(line)
        registry = tuple(columns[:3]) == VERSIONS_HEADER and len(columns) == 4
        matrix = columns[:1] == ["Funktion"] and columns[-1:] == ["Hinweis"]
        if not (registry or matrix):
            continue
        if not heading or len(columns) < 3 or any(not name for name in columns):
            raise ValueError(f"Zeile {index}: Bereich oder Versionsspalte fehlt.")
        variants = [plain(label) for label in columns[1:-1]]
        if matrix and len(set(variants)) != len(variants):
            raise ValueError(f"Zeile {index}: Doppelte Versionsspalten.")
        divider = split_row(lines[index]) if index < len(lines) else []
        if len(divider) != len(columns) or not all(re.fullmatch(r":?-{3,}:?", cell) for cell in divider):
            raise ValueError(f"Zeile {index + 1}: Ungültige Tabellen-Trennzeile.")
        index += 1
        rows = []
        while index < len(lines) and "|" in lines[index] and not HEADING.match(lines[index]):
            row = split_row(lines[index])
            index += 1
            if len(row) != len(columns) or not row[0]:
                raise ValueError(f"Zeile {index}: Unvollständige Tabellenzeile.")
            if registry:
                name, package, number, distribution = map(plain, row)
                if name in versions or not number:
                    raise ValueError(f"Zeile {index}: Doppelte Variante oder fehlende Versionsnummer.")
                versions[name] = (package, number, distribution)
            else:
                codes = [plain(code) for code in row[1:-1]]
                rows.append((plain(row[0]), [code if code in STATUS else "?" for code in codes], row[-1]))
        if matrix:
            sections.append((heading, variants, rows))
    if not sections:
        raise ValueError("Keine Tabellen mit den Spalten „Funktion“ und „Hinweis“ gefunden.")
    return context, versions, sections


def text_cell(sheet, row, column, value):
    cell = sheet.cell(row, column, value)
    cell.data_type = "s"
    cell.alignment = Alignment(vertical="center", wrap_text=True)
    return cell


def line_count(text, width):
    return sum(max(1, len(wrap(line, width))) for line in text.split("\n"))


def header(sheet, row, labels, widths):
    for column, (label, width) in enumerate(zip(labels, widths), start=1):
        cell = text_cell(sheet, row, column, label)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="17365D")
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        sheet.column_dimensions[get_column_letter(column)].width = width
    lines = max(line_count(label, width - 3) for label, width in zip(labels, widths))
    sheet.row_dimensions[row].height = max(26, lines * 15 + 6)
    sheet.freeze_panes = f"B{row + 1}"
    sheet.sheet_view.showGridLines = False


def status_cell(sheet, row, column, code, count=None):
    symbol, _, background, foreground = STATUS[code]
    cell = sheet.cell(row, column, symbol if count is None else count)
    cell.font = Font(bold=True, color=foreground)
    cell.fill = PatternFill("solid", fgColor=background)
    cell.alignment = Alignment(horizontal="center", vertical="center")


def link_cell(sheet, row, column, label, title, target):
    cell = text_cell(sheet, row, column, label)
    escaped = title.replace("'", "''")
    cell.hyperlink = Hyperlink(ref=cell.coordinate, location=f"'{escaped}'!{target}")
    cell.font = Font(color="1E40AF", underline="single")


def sheet_title(workbook, name):
    name = re.sub(r"[\[\]:*?/\\]", " ", name).strip(" '") or "Bereich"
    used = {title.casefold() for title in workbook.sheetnames} | {"history"}
    title = name[:31].rstrip(" '")
    number = 2
    while title.casefold() in used:
        suffix = f" ({number})"
        title = name[:31 - len(suffix)].rstrip(" '") + suffix
        number += 1
    return title


def build_workbook(markdown):
    context, versions, sections = read_matrix(markdown)
    workbook = Workbook()
    overview = workbook.active
    overview.title = "Übersicht"
    text_cell(overview, 1, 1, "Funktionsmatrix").font = Font(size=16, bold=True, color="17365D")
    for row, line in enumerate(context, start=2):
        overview.merge_cells(start_row=row, start_column=1, end_row=row, end_column=9)
        text_cell(overview, row, 1, line)
        overview.row_dimensions[row].height = max(19, line_count(line, 146) * 15 + 4)

    counts = {variant: Counter() for variant in versions}
    area_links = []
    for name, variants, rows in sections:
        sheet = workbook.create_sheet(sheet_title(workbook, name))
        area_links.append((name, sheet.title))
        text_cell(sheet, 1, 1, name).font = Font(size=14, bold=True, color="17365D")
        labels = []
        for variant in variants:
            counts.setdefault(variant, Counter())
            number = versions.get(variant, ("", "", ""))[1]
            labels.append(f"{variant}\n{number}" if number else variant)
        widths = [38, *[min(30, max(17, len(label) + 2)) for label in variants], 68]
        header(sheet, 3, ["Funktion", *labels, "Hinweis"], widths)
        last_column = len(widths)
        for row, (function, codes, note) in enumerate(rows, start=4):
            text_cell(sheet, row, 1, function)
            for column, (variant, code) in enumerate(zip(variants, codes), start=2):
                counts[variant][code] += 1
                status_cell(sheet, row, column, code)
            text_cell(sheet, row, last_column, note)
            lines = max(line_count(function, 35), line_count(note, 65))
            sheet.row_dimensions[row].height = min(409, max(19, lines * 15 + 4))
        sheet.auto_filter.ref = f"A3:{get_column_letter(last_column)}{3 + len(rows)}"

    summary_header = len(context) + 3
    header(overview, summary_header, ["Variante", "Paket", "Version", "Vertriebsweg", *STATUS],
           [34, 30, 30, 56, 9, 9, 9, 9, 9])
    for row, (variant, totals) in enumerate(counts.items(), start=summary_header + 1):
        package, number, distribution = versions.get(variant, ("", "", ""))
        values = (variant, package, number, distribution)
        for column, value in enumerate(values, start=1):
            text_cell(overview, row, column, value)
        lines = max(line_count(value, width) for value, width in zip(values, (31, 27, 27, 53)))
        overview.row_dimensions[row].height = max(19, lines * 15 + 4)
        for column, code in enumerate(STATUS, start=5):
            status_cell(overview, row, column, code, count=totals[code])
    last_summary_row = summary_header + len(counts)
    overview.auto_filter.ref = f"A{summary_header}:I{last_summary_row}"

    legend_row = last_summary_row + 2
    text_cell(overview, legend_row, 1, "Legende").font = Font(bold=True)
    for row, (code, (symbol, meaning, _, _)) in enumerate(STATUS.items(), start=legend_row + 1):
        status_cell(overview, row, 1, code)
        text_cell(overview, row, 2, f"{code} ({symbol}) · {meaning}")
        overview.row_dimensions[row].height = 30
    text_cell(overview, legend_row, 4, "Bereiche").font = Font(bold=True)
    for row, (name, title) in enumerate(area_links, start=legend_row + 1):
        link_cell(overview, row, 4, name, title, "A1")
        link_cell(workbook[title], 2, 1, "Legende → Übersicht", overview.title, f"A{legend_row}")
    return workbook


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=DOCS / "FUNKTIONSMATRIX.md")
    parser.add_argument("--output", type=Path, default=DOCS / "Funktionsmatrix.xlsx")
    args = parser.parse_args()
    if args.input.resolve() == args.output.resolve():
        parser.error("Eingabe und Ausgabe müssen verschiedene Dateien sein.")
    try:
        workbook = build_workbook(args.input.read_text(encoding="utf-8-sig"))
        workbook.save(args.output)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
