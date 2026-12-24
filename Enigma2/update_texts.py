# -*- coding: utf-8 -*-
"""Collect every text of the plugin: python Enigma2/update_texts.py

The plugin writes its texts as t("German", "English"). Turkish, French and Italian come from the
file all Dado Players share. Texts that only exist on Enigma2 keep the translation they have here.
"""
from __future__ import unicode_literals

import ast
import glob
import io
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLUGIN = os.path.join(ROOT, "Enigma2", "plugin", "usr", "lib", "enigma2", "python", "Plugins", "Extensions", "DadoPlayer")
SHARED = "playback-languages.json", "settings-sections.json"
TARGET = os.path.join(PLUGIN, "translations.json")


def read(*parts):
    with io.open(os.path.join(*parts), encoding="utf-8") as handle:
        return handle.read()


def plugin_texts():
    """{(German, English): file} for every call of t."""
    pairs = {}
    for path in sorted(glob.glob(os.path.join(PLUGIN, "*.py"))):
        for node in ast.walk(ast.parse(read(path))):
            if not isinstance(node, ast.Call) or len(node.args) != 2:
                continue
            name = getattr(node.func, "attr", getattr(node.func, "id", ""))
            values = [getattr(argument, "value", None) for argument in node.args]
            if name == "t" and all(isinstance(value, str) for value in values):
                pairs.setdefault(tuple(values), os.path.basename(path))
    for path in SHARED:
        for row in json.loads(read(PLUGIN, path)):
            pairs.setdefault((row["de"], row["en"]), path)
    sys.path.insert(0, os.path.dirname(PLUGIN))
    from DadoPlayer.cinema import TABS
    from DadoPlayer.presentation import NAV
    pairs.update({(row[1], row[2]): "NAV" for row in NAV + TABS if row[1]})
    return pairs


def original_texts():
    """The pairs of the TV app, which is the model for all names."""
    pairs = set()
    for path in glob.glob(os.path.join(ROOT, "SmartTV", "client", "src", "*.ts*")):
        found = re.findall(r'"((?:[^"\\\n]|\\.)*)",\s*"((?:[^"\\\n]|\\.)*)"', read(path))
        found += re.findall(r"'((?:[^'\\\n]|\\.)*)',\s*'((?:[^'\\\n]|\\.)*)'", read(path))
        pairs.update(found)
    for name in SHARED:
        pairs.update((row["de"], row["en"]) for row in json.loads(read(ROOT, "shared", name)))
    return pairs


def main():
    for name in SHARED:
        with io.open(os.path.join(PLUGIN, name), "w", encoding="utf-8", newline="\n") as handle:
            handle.write(read(ROOT, "shared", name).replace("\r\n", "\n"))
    shared, own = json.loads(read(ROOT, "shared", "translations.json")), json.loads(read(TARGET))
    texts, missing = {}, []
    for (_, english) in plugin_texts():
        row = shared.get(english) or own.get(english)
        if row:
            texts[english] = row
        else:
            missing.append(english)
    with io.open(TARGET, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(texts, ensure_ascii=False, indent=1, sort_keys=True) + "\n")
    originals = original_texts()
    print("%d texts, without translation:" % len(texts))
    for english in sorted(missing):
        print("  " + english)
    print("Not in the TV app:")
    for pair, path in sorted(plugin_texts().items(), key=lambda row: row[1]):
        if pair not in originals:
            print("  %s: %s | %s" % (path, pair[0], pair[1]))


if __name__ == "__main__":
    main()
