RSA speed fix 2 (17 Dec 2026)  -  apply on top of the "speed" commit (2ad093c)

From your repo folder:
    git apply rsa_speed_fix_2\speed2.patch
(or copy the "RSA Frontend" and "RSA with NODE JS" folders over yours - same paths)
Then commit and push. Render redeploys the server; the admin site rebuilds. No database changes.
