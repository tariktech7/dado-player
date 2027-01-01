#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Check Python 3 syntax and Python 2.7 compatibility rules for the Enigma2 plugin."""
from __future__ import print_function

import ast
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
PLUGIN_DIR = os.path.join(ROOT, "plugin")


def check_file(path):
    errors = []
    with open(path, "rb") as handle:
        raw = handle.read()
    try:
        source = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        return ["UTF-8 decode failed: %s" % exc]

    try:
        tree = ast.parse(source, filename=path)
    except SyntaxError as exc:
        return ["Python 3 SyntaxError line %s: %s" % (exc.lineno, exc.msg)]

    for minor in (12, 13, 14):
        if sys.version_info[:2] >= (3, minor):
            try:
                ast.parse(source, filename=path, feature_version=(3, minor))
            except SyntaxError as exc:
                errors.append("Python 3.%d syntax at line %s: %s" % (minor, exc.lineno, exc.msg))

    try:
        compile(tree, path, "exec")
    except Exception as exc:
        errors.append("Compile failed: %s" % exc)

    if any(ord(letter) > 127 for letter in source) and "coding: utf-8" not in "".join(source.splitlines()[:2]):
        errors.append("Python 2.7 needs the coding line")
    divides = any(isinstance(node, ast.ImportFrom) and node.module == "__future__" and
                  "division" in [row.name for row in node.names] for node in tree.body)

    # Disallow Python-3-only AST constructs that fail on DreamOS Python 2.7.
    for node in ast.walk(tree):
        lineno = getattr(node, "lineno", "?")
        if hasattr(ast, "JoinedStr") and isinstance(node, ast.JoinedStr):
            errors.append("line %s: f-string is not supported in Python 2.7" % lineno)
        if hasattr(ast, "AnnAssign") and isinstance(node, ast.AnnAssign):
            errors.append("line %s: variable type annotation is not supported in Python 2.7" % lineno)
        if hasattr(ast, "NamedExpr") and isinstance(node, ast.NamedExpr):
            errors.append("line %s: walrus operator := is not supported in Python 2.7" % lineno)
        if hasattr(ast, "AsyncFunctionDef") and isinstance(node, ast.AsyncFunctionDef):
            errors.append("line %s: async def is not supported in Python 2.7" % lineno)
        if hasattr(ast, "Await") and isinstance(node, ast.Await):
            errors.append("line %s: await is not supported in Python 2.7" % lineno)
        if hasattr(ast, "YieldFrom") and isinstance(node, ast.YieldFrom):
            errors.append("line %s: yield from is not supported in Python 2.7" % lineno)
        if hasattr(ast, "Nonlocal") and isinstance(node, ast.Nonlocal):
            errors.append("line %s: nonlocal is not supported in Python 2.7" % lineno)
        if hasattr(ast, "Match") and isinstance(node, ast.Match):
            errors.append("line %s: match/case is not supported in Python 2.7" % lineno)
        if isinstance(node, ast.FunctionDef):
            if node.returns is not None:
                errors.append("line %s: return annotation is not supported in Python 2.7" % lineno)
            for arg in node.args.args:
                if getattr(arg, "annotation", None) is not None:
                    errors.append("line %s: arg annotation is not supported in Python 2.7" % lineno)
            if getattr(node.args, "kwonlyargs", None):
                errors.append("line %s: keyword-only args are not supported in Python 2.7" % lineno)
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            if node.func.id == "super" and not node.args:
                errors.append("line %s: zero-arg super() is not supported in Python 2.7" % lineno)
            if node.func.id in ("min", "max") and any(word.arg == "default" for word in node.keywords):
                errors.append("line %s: min/max with a default is not supported in Python 2.7" % lineno)
        if isinstance(node, ast.Call):
            stars = [index for index, value in enumerate(node.args) if isinstance(value, ast.Starred)]
            if stars and stars != [len(node.args) - 1] or len([1 for word in node.keywords if word.arg is None]) > 1:
                errors.append("line %s: arguments after *args are not supported in Python 2.7" % lineno)
            if any(word.arg == "exist_ok" for word in node.keywords):
                errors.append("line %s: exist_ok is not supported in Python 2.7" % lineno)
        if isinstance(node, (ast.List, ast.Tuple, ast.Set)) and any(isinstance(value, ast.Starred) for value in node.elts):
            errors.append("line %s: unpacking with * is not supported in Python 2.7" % lineno)
        if isinstance(node, ast.Dict) and None in node.keys:
            errors.append("line %s: unpacking with ** is not supported in Python 2.7" % lineno)
        if isinstance(node, ast.Raise) and node.cause is not None:
            errors.append("line %s: raise from is not supported in Python 2.7" % lineno)
        if isinstance(node, ast.Name) and node.id in ("FileNotFoundError", "PermissionError", "TimeoutError", "ConnectionError"):
            errors.append("line %s: %s does not exist in Python 2.7" % (lineno, node.id))
        if isinstance(node, ast.Attribute) and node.attr in ("casefold", "monotonic", "perf_counter", "to_bytes", "from_bytes"):
            errors.append("line %s: %s does not exist in Python 2.7" % (lineno, node.attr))
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Div) and not divides:
            errors.append("line %s: / needs from __future__ import division" % lineno)

    # Check that pure data modules never import Enigma2 UI/runtime modules.
    base = os.path.basename(path)
    if base in ("compat.py", "models.py", "storage.py", "client.py", "async_jobs.py", "skins.py",
                "artwork.py", "catalog_ui.py", "presentation.py", "updater.py", "scene.py", "pages.py", "cinema.py",
                "sport.py"):
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    if alias.name.split(".")[0] in ("enigma", "Screens", "Components", "Plugins"):
                        errors.append("line %s: forbidden Enigma import %s in core module" % (node.lineno, alias.name))
            if isinstance(node, ast.ImportFrom) and node.module:
                if node.module.split(".")[0] in ("enigma", "Screens", "Components", "Plugins"):
                    errors.append("line %s: forbidden Enigma import %s in core module" % (node.lineno, node.module))

    return errors


def main():
    failed = False
    count = 0
    for dirpath, _dirnames, filenames in os.walk(PLUGIN_DIR):
        for name in sorted(filenames):
            if not name.endswith(".py"):
                continue
            path = os.path.join(dirpath, name)
            count += 1
            errors = check_file(path)
            rel = os.path.relpath(path, ROOT)
            if errors:
                failed = True
                print("FAIL %s" % rel)
                for err in errors:
                    print("  - %s" % err)
            else:
                print("OK   %s" % rel)
    print("Checked %d plugin files (Python %s)." % (count, sys.version.split()[0]))
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
