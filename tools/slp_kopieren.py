#!/usr/bin/env python3
"""DiCo zeichnet mit einer Kopie des Stromlaufplans (slp.html, ohne die Brücke _shim.js).
Nach jeder Änderung am Stromlaufplan aufrufen:  python3 tools/slp_kopieren.py  (die Tests prüfen, ob beide übereinstimmen)"""
import os
M = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'module')
s = open(os.path.join(M, 'stromlaufplan', 'index.html'), encoding='utf-8', newline='').read()
open(os.path.join(M, 'dico-manager', 'slp.html'), 'w', encoding='utf-8', newline='').write(s.replace('<script src="../_shim.js"></script>\n', '', 1))
print('slp.html ist aktuell')
