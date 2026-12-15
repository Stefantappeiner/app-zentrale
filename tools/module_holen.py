#!/usr/bin/env python3
"""Sammelt den aktuellen Stand der Apps als Module für HTT Büro ein (src/module/<app>/).
Aufruf vor jedem Release:  python3 tools/module_holen.py"""
import os, shutil, re
HIER = os.path.dirname(os.path.abspath(__file__)); ZIEL = os.path.join(HIER, '..', 'src', 'module'); BASIS = os.path.join(HIER, '..', '..')
QUELLEN = {'angebote': 'angebote/src', 'dico-manager': 'dico-manager/dist', 'hydraulikschema': 'hydraulikschema/src',
           'stromlaufplan': 'stromlaufplan/src', 'jahresbilanz': 'jahresbilanz/src'}
for app, q in QUELLEN.items():
    src = os.path.join(BASIS, q); dst = os.path.join(ZIEL, app)
    if os.path.isdir(dst): shutil.rmtree(dst)
    shutil.copytree(src, dst)
    f = os.path.join(dst, 'index.html'); s = open(f, encoding='utf-8').read()
    s = re.sub(r'<head([^>]*)>', r'<head\1>\n<script src="../_shim.js"></script>', s, count=1)
    open(f, 'w', encoding='utf-8').write(s)
    if app == 'dico-manager':  # DiCo zeichnet mit dem aktuellen Stromlaufplan
        shutil.copyfile(os.path.join(BASIS, 'stromlaufplan/src/index.html'), os.path.join(dst, 'slp.html'))
    print(app, 'ok')
