#!/usr/bin/env python3
"""Read-only business-data verification of a new empty local devbox."""
import argparse,http.cookiejar,json,pathlib,urllib.request
p=argparse.ArgumentParser();p.add_argument('bundle');a=p.parse_args();root=pathlib.Path(a.bundle)
env=dict(line.split('=',1) for line in (root/'.env').read_text().splitlines() if '=' in line)
base='http://localhost:'+env['API_PORT'];opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def call(path,body=None):
 request=urllib.request.Request(base+path,data=None if body is None else json.dumps(body).encode(),headers={'Content-Type':'application/json','X-Commerce-Client':'admin'})
 with opener.open(request,timeout=30) as r:return json.load(r)
assert call('/healthz')['status']=='ok'
assert call('/api/v1/products')['data']==[]
assert call('/api/v1/categories')['data']==[]
assert call('/api/v1/shipping-methods')['data']==[]
assert call('/api/v1/auth/password',{'username':'devbox-admin','password':env['ADMIN_PASSWORD']})['access_token']
assert call('/api/v1/admin/products')['data']==[]
assert call('/api/v1/admin/summary')['data']['orders']==0
report={'layer':'local Docker HTTP','empty_catalog':True,'empty_categories':True,'empty_shipping':True,'zero_orders':True,'admin_login':True,'business_records_created':0}
(root/'verification.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report))
