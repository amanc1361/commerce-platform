#!/usr/bin/env python3
"""Build a self-contained Persian deployment manual from repository Markdown."""
from pathlib import Path
import base64
import html
import json
from markdown_it import MarkdownIt

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'delivery/deployment-guides'
SOURCES = [
 ('سرور مشترک و استفاده از دیتابیس و Redis موجود', 'docs/shared-server.md'),
 ('نصب اولیه با یک فرمان', 'docs/one-command-install.md'),
 ('نصب، انتشار، ارتقا و پشتیبان‌گیری مستقل', 'README.md'),
 ('بسته قالب، worker، پیش‌نمایش و فعال‌سازی', 'docs/theme-package.md'),
 ('اتصال قالب مستقل در سه مرحله', 'docs/connect-a-theme.md'),
 ('اتصال فنی قالب Next.js بیرونی', 'docs/external-next-template.md'),
 ('اجرای پایلوت محلی', 'docs/pilot.md'),
 ('محیط توسعه مستقل فرانت', 'scripts/frontend-devbox/README.fa.md'),
 ('کیت تحویل به طراح', 'docs/designer-kit.md'),
 ('معماری و مرز مسئولیت‌ها', 'docs/architecture.md'),
 ('راهنمای جامع قدیمی؛ مرجع تکمیلی نسخه ۱.۰.۱', 'docs/platform-from-zero-guide.md'),
 ('سوابق بررسی و محدودیت‌های اعتبارسنجی', 'docs/validation.md'),
 ('یادداشت انتشار ۱.۰.۲', 'docs/releases/v1.0.2.md'),
 ('یادداشت انتشار ۱.۱.۱', 'docs/releases/v1.1.1.md'),
]

def main():
 OUT.mkdir(parents=True, exist_ok=True)
 md = MarkdownIt('commonmark', {'html': False}).enable('table')
 font = base64.b64encode((ROOT/'admin/public/assets/sans-fa.woff').read_bytes()).decode()
 bold = base64.b64encode((ROOT/'admin/public/assets/sans-fa-bold.woff').read_bytes()).decode()
 css = '''
 @font-face{font-family:Fa;src:url(data:font/woff;base64,FONT)}
 @font-face{font-family:Fa;src:url(data:font/woff;base64,BOLD);font-weight:700}
 @page{size:A4;margin:18mm 16mm 20mm}
 *{box-sizing:border-box} body{font-family:Fa,sans-serif;font-size:10pt;line-height:1.95;color:#172637;margin:0;direction:rtl}
 h1,h2,h3,h4{line-height:1.65;break-after:avoid;color:#123e52}h1{font-size:21pt}h2{font-size:15pt;margin-top:8mm}h3{font-size:12pt}
 p{orphans:3;widows:3}a{color:#006b83;text-decoration:none;overflow-wrap:anywhere}
 pre{direction:ltr;text-align:left;unicode-bidi:isolate;background:#f0f4f6;border:1px solid #d5dfe5;border-radius:4px;padding:3mm;font:8pt/1.65 monospace;white-space:pre-wrap;overflow-wrap:anywhere;tab-size:2}
 code{direction:ltr;unicode-bidi:isolate;display:inline;font-family:monospace;font-size:.88em;overflow-wrap:anywhere}pre code{font:inherit}
 table{width:100%;border-collapse:collapse;font-size:8.5pt;margin:4mm 0;table-layout:fixed}th,td{border:1px solid #cfdae0;padding:2mm;text-align:right;overflow-wrap:anywhere}th{background:#e8f0f4}thead{display:table-header-group}tr{break-inside:avoid}
 blockquote,.notice{border-right:4px solid #008b98;background:#eff7f8;padding:3mm 4mm;margin:4mm 0}
 .cover{break-after:page;padding-top:28mm}.cover h1{font-size:32pt;line-height:1.8}.eyebrow{font-size:11pt;color:#008392}.cover p{font-size:13pt}.meta{font-size:10pt!important;color:#566b79}
 .toc{break-after:page}.toc li{margin:2mm 0}.chapter{break-before:page}.chapter-head{border-bottom:2px solid #008b98;margin-bottom:7mm}.source{font-size:8pt;color:#607482;direction:ltr;text-align:right}.chapter-index{font-size:10pt;color:#008392}
 '''.replace('FONT',font).replace('BOLD',bold)
 cover='''<section class="cover"><div class="eyebrow">COMMERCE PLATFORM • DEPLOYMENT HANDBOOK</div><h1>مجموعه راهنماهای<br>استقرار فروشگاه</h1><p>نصب اولیه، سرور مشترک، قالب مستقل، ارتقا، پشتیبان‌گیری و بازگشت نسخه</p><p class="meta">تاریخ گردآوری: ۲۰۲۶/۱۲/۱۲ · ۱۴ راهنما · متن کامل اسناد مخزن</p><div class="notice"><b>مسیر مناسب سناریوی فعلی شما</b><p>برای چند پروژه روی یک سرور و استفاده از PostgreSQL و Redis موجود، از فصل اول شروع کنید. نصب‌کننده یک‌فرمانی فصل دوم مخصوص حالت مستقل است.</p></div><p class="meta">این PDF از فایل‌های محلی تهیه شده است. قابلیت سرور مشترک هنوز منتشر یا روی سرور واقعی مستقر نشده؛ برای worker آن باید ایمیج جدید منتشر شود. نمونه دامنه‌ها، رمزها و نسخه‌ها باید متناسب با نصب مقصد جایگزین شوند.</p></section>'''
 toc='<section class="toc"><h1>فهرست راهنماها</h1><ol>'+''.join(f'<li><a href="#chapter-{i}">{html.escape(title)}</a></li>' for i,(title,_) in enumerate(SOURCES,1))+'</ol><div class="notice">اسناد به‌طور کامل گردآوری شده‌اند و ممکن است موضوعات تکرار شوند. راهنمای جامع فصل ۱۱ بر مبنای نسخه قدیمی ۱.۰.۱ است؛ برای سرور مشترک، نصب جدید و بسته قالب به فصل‌های ۱، ۲ و ۴ رجوع کنید. تاریخ و شواهد آزمون هر سند به همان نسخه مربوط است؛ گردآوری PDF به معنای تکرار آن آزمون‌ها نیست.</div></section>'
 chapters=[]
 paths={str((ROOT/name).resolve()):i for i,(_,name) in enumerate(SOURCES,1)}
 stats=[]
 for i,(title,name) in enumerate(SOURCES,1):
  source=ROOT/name
  tokens=md.parse(source.read_text())
  # Link included documents to the corresponding chapter within this PDF.
  for token in tokens:
   for child in token.children or []:
    if child.type=='link_open':
     href=child.attrGet('href') or ''
     if href and not href.startswith(('http:', 'https:', 'mailto:', '#')):
      target=str((source.parent/href.split('#')[0]).resolve())
      if target in paths:child.attrSet('href',f'#chapter-{paths[target]}')
  body=md.renderer.render(tokens,md.options,{})
  chapters.append(f'<section class="chapter" id="chapter-{i}"><header class="chapter-head"><div class="chapter-index">فصل {i}</div><h1>{html.escape(title)}</h1><div class="source">{html.escape(name)}</div></header>{body}</section>')
  stats.append({'chapter':i,'source':name,'lines':len(source.read_text().splitlines())})
 (OUT/'deployment-guides.fa.html').write_text('<!DOCTYPE html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>مجموعه راهنماهای استقرار فروشگاه</title><style>'+css+'</style><body>'+cover+toc+''.join(chapters)+'</body></html>')
 (OUT/'sources.json').write_text(json.dumps(stats,ensure_ascii=False,indent=2)+'\n')
 print(f'Included {len(stats)} complete documents ({sum(s["lines"] for s in stats)} source lines).')

if __name__=='__main__':main()
