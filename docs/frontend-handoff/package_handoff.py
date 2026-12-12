from pathlib import Path
import subprocess,shutil,hashlib,zipfile
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'delivery/frontend-handoff'
pdf=OUT/'frontend-developer-guide.fa.pdf'
shutil.copyfile(ROOT/'delivery/commerce-designer-kit-v2.zip',OUT/'commerce-frontend-source.zip')
attachments=[OUT/'commerce-frontend-starter.bundle',OUT/'commerce-frontend-source.zip',OUT/'handoff-version.json']
for index,file in enumerate(attachments):
 pending=OUT/f'.pdf-attachment-{index}.pdf'
 subprocess.run(['pdfattach',str(pdf),str(file),str(pending)],check=True)
 pending.replace(pdf)
readme="""بسته تحویل فرانت‌کار
۱. frontend-developer-guide.fa.pdf را بخوانید؛ راهنمای کامل ۲۴ صفحه‌ای است.
۲. لینک رسمی هسته: https://github.com/amanc1361/commerce-platform
۳. نسخه جدید کیت هنوز روی GitHub منتشر نشده است. وضعیت نسخه‌ها داخل PDF آمده است.
۴. برای شروع مطابق همین سند، فایل Git مستقل ضمیمه را باز کنید:
git clone --branch main ./commerce-frontend-starter.bundle client-shop
cd client-shop
۵. API واقعی آزمایشی را از مسئول سیستم بگیرید و دستورهای صفحه ۶ را اجرا کنید.
۶. اگر Git ندارید، commerce-frontend-source.zip همان سورس مستقل را دارد.
۷. بسته Git، ZIP سورس و اطلاعات نسخه در Attachments خود PDF نیز موجودند.
۸. سورس ZIP یا Git bundle را در بخش نصب قالب پنل بارگذاری نکنید.
"""
(OUT/'README.fa.txt').write_text(readme)
files=[pdf,*attachments,OUT/'frontend-developer-guide.fa.html',OUT/'README.fa.txt']
checks=''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.name+'\n' for p in files)
(OUT/'SHA256SUMS.txt').write_text(checks)
archive=ROOT/'delivery/frontend-developer-handoff.zip'
with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_DEFLATED) as z:
 for file in [*files,OUT/'SHA256SUMS.txt']:z.write(file,file.name)
print('PDF with source attachments:',pdf)
print('Complete handoff:',archive)
subprocess.run(['pdfdetach','-list',str(pdf)],check=True)
