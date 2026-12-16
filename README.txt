RSA server speed fix (Dec 2026)
- Copy the "RSA with NODE JS" folder over the one in your repo (same paths), or run:
      git apply rsa_speed_fix\speed.patch
- Also remove the big patch file that was committed by mistake:
      git rm changes.patch
- Commit and push; Render redeploys. No database changes.
