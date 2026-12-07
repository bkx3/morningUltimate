#!/usr/bin/env python3
"""Build one row per completed Mon/Wed/Fri game, using ERA5 and KPAO bulk files."""
import argparse, csv, json, sqlite3, statistics
from datetime import datetime, date, timedelta, timezone, time
from pathlib import Path
from collections import defaultdict
from math import *
from zoneinfo import ZoneInfo
LAT, LON=37.4229218,-122.1435578
LOCAL=ZoneInfo("America/Los_Angeles")
UTC=timezone.utc
START, END=date(2001,12,7),date(2026,12,6)
D=timedelta(days=1)
MIDHOUR=timedelta(minutes=30)
H=timedelta(hours=1)
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('raw',type=Path)
parser.add_argument('output',type=Path)
parser.add_argument('end',nargs='?',type=date.fromisoformat,default=END)
parser.add_argument('--start',type=date.fromisoformat,default=START)
args=parser.parse_args()
raw,out,START,END=args.raw,args.output,args.start,args.end
if START>END: parser.error('Start date must not follow end date')
def solar(t):
    j=t.timestamp()/86400+2440587.5
    c=(j-2451545)/36525
    l=(280.46646+c*(36000.76983+c*.0003032))%360
    m=radians(357.52911+c*(35999.05029-.0001537*c))
    e=.016708634-c*(.000042037+.0000001267*c)
    true=l+sin(m)*(1.914602-c*(.004817+.000014*c))+sin(2*m)*(.019993-.000101*c)+sin(3*m)*.000289
    omega=radians(125.04-1934.136*c)
    lp=radians(true-.00569-.00478*sin(omega))
    eps=radians(23+(26+(21.448-c*(46.815+c*(.00059-c*.001813)))/60)/60+.00256*cos(omega))
    dec=asin(sin(eps)*sin(lp))
    y=tan(eps/2)**2
    lr=radians(l)
    eq=4*degrees(y*sin(2*lr)-2*e*sin(m)+4*e*y*sin(m)*cos(2*lr)-.5*y*y*sin(4*lr)-1.25*e*e*sin(2*m))
    solar_min=((t.timestamp()%86400)/60+eq+4*LON)%1440
    ha=radians(solar_min/4-180)
    a=radians(LAT)
    return degrees(asin(sin(a)*sin(dec)+cos(a)*cos(dec)*cos(ha)))
def daylight(d,start,end):
    lo=datetime.combine(d,time(4),LOCAL).astimezone(UTC);hi=lo+H*5
    for _ in range(20):
        mid=lo+(hi-lo)/2
        if solar(mid)<-.833: lo=mid
        else: hi=mid
    return hi.astimezone(LOCAL).isoformat(timespec='seconds'),round(max(0,min(60,(end-max(hi,start)).total_seconds()/60)),2)
def num(val):
    try:return float(val)
    except (TypeError,ValueError):return None
def agg(seq,f):
    x=[n for n in seq if n is not None]
    return round(f(x),3) if x else None
def mean(seq):return agg(seq,statistics.mean)
wx={}
for f in sorted((raw/'official').glob('era-*.json')):
    src=json.loads(f.read_text())
    assert src['utc_offset_seconds']==0,f
    h=src['hourly']
    keys=['temperature_2m','wind_speed_10m','precipitation','shortwave_radiation']
    for t,*vals in zip(h['time'],*(h[k] for k in keys),strict=True):
        assert t not in wx,t
        wx[t]=vals
gusts={}
for f in sorted((raw/'gust-era5').glob('era-*.json')):
    j=json.loads(f.read_text())
    assert j['utc_offset_seconds']==0,f
    g=j['hourly']
    gusts.update(zip(g['time'],g['wind_gusts_10m'],strict=True))
fallback={}
if (raw/'ifs-recent.json').is_file():
    j=json.loads((raw/'ifs-recent.json').read_text())
    assert j['utc_offset_seconds']==0
    h=j['hourly']
    fallback={
        t:vals for t,*vals in zip(h['time'],*(h[k] for k in ['temperature_2m','wind_speed_10m','precipitation','shortwave_radiation','wind_gusts_10m']),strict=True)
    }
obs=defaultdict(dict)
with (raw/'pao.csv').open() as f:
    for r in csv.DictReader(f):
        t=datetime.fromisoformat(r['valid']).replace(tzinfo=UTC).astimezone(LOCAL)
        if t.weekday() in (0,2,4) and t.hour==7:
            v=[num(r[x]) for x in ('tmpf','sknt','gust')]
            obs[t.date()][t.isoformat()]=[v[0],*(x*1.150779448 if x is not None else None for x in v[1:])]
rows=[];d=START
while d<=END:
    if d.weekday() in (0,2,4):
        s=datetime.combine(d,time(7),LOCAL).astimezone(UTC);e=s+H
        at=lambda t:wx.get(t.isoformat(timespec='minutes')[:16],[None]*4)
        a,b=at(s),at(e)
        hs,he=(t.isoformat(timespec='minutes')[:16] for t in (s,e))
        fa,fb=(fallback.get(t,[None]*5) for t in (hs,he))
        if None not in (a[0],b[0]): fa=fb=[None]*5
        ga,gb=(gusts.get(t) for t in (hs,he))
        os=obs[d]; v=list(os.values())
        sr,dl=daylight(d,s,e)
        rows.append(dict(game_date=d.isoformat(),weekday=d.strftime('%A'),start_utc=s.isoformat(),end_utc=e.isoformat(),game_status='assumed_played',
            era5_temp_7_f=a[0],era5_temp_8_f=b[0],era5_temp_low_f=min(a[0],b[0]) if None not in (a[0],b[0]) else None,era5_temp_high_f=max(a[0],b[0]) if None not in (a[0],b[0]) else None,
            era5_wind_7_mph=a[1],era5_wind_8_mph=b[1],era5_wind_avg_mph=mean([a[1],b[1]]) if None not in (a[1],b[1]) else None,era5_precip_7_to_8_mm=b[2],era5_solar_7_to_8_avg_wm2=b[3],era5_gust_7_mph=ga,era5_gust_8_mph=gb,era5_largest_sampled_gust_mph=agg([ga,gb],max),
            ifs_fallback_temp_7_f=fa[0],ifs_fallback_temp_8_f=fb[0],ifs_fallback_wind_avg_mph=mean([fa[1],fb[1]]) if None not in (fa[1],fb[1]) else None,ifs_fallback_precip_mm=fb[2],ifs_fallback_solar_avg_wm2=fb[3],ifs_fallback_largest_sampled_gust_mph=agg([fa[4],fb[4]],max),
            kpao_report_count=len(v),kpao_temp_low_f=agg([x[0] for x in v],min),kpao_temp_high_f=agg([x[0] for x in v],max),kpao_wind_avg_mph=mean([x[1] for x in v]),kpao_reported_gust_max_mph=agg([x[2] for x in v],max),sunrise_local=sr,daylight_minutes_7_to_8=dl,sun_elevation_7_deg=round(solar(s),4),sun_elevation_8_deg=round(solar(e),4)))
    d+=D
assert len(rows)==len({r['game_date'] for r in rows})
assert all(0<=r['daylight_minutes_7_to_8']<=60 for r in rows)
assert set(r['start_utc'][11:16] for r in rows)<={'14:00','15:00'}
cols=list(rows[0])
out.mkdir(parents=True,exist_ok=True)
with (out/'game_weather.csv').open('w',newline='') as f:
    w=csv.DictWriter(f,cols);w.writeheader();w.writerows(rows)
with sqlite3.connect(out/'morning_ultimate_weather.sqlite') as db:
    db.execute('DROP TABLE IF EXISTS games')
    db.execute('DROP TABLE IF EXISTS metadata')
    db.execute('CREATE TABLE games ('+','.join(k+(' TEXT PRIMARY KEY' if k=='game_date' else ' TEXT' if k in cols[:5] or k=='sunrise_local' else ' INTEGER' if k=='kpao_report_count' else ' REAL') for k in cols)+')')
    db.executemany('INSERT INTO games VALUES ('+','.join('?' for _ in cols)+')',([r[k] for k in cols] for r in rows))
    db.execute('CREATE TABLE metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL)')
    db.executemany('INSERT INTO metadata VALUES (?,?)',[('timezone',str(LOCAL)),('location',f'{LAT},{LON}'),('assumption','All Monday Wednesday Friday slots played. Weather modeled at fixed Mayfield reference point; historical venue unverified.'),('era5','Open-Meteo / Copernicus ERA5, CC BY 4.0; field-area estimates, not on-field measurements.'),('ifs','Open-Meteo ECMWF IFS fills newest games separately where ERA5 is pending. Not pooled into the ERA5 ranks.'),('station','Iowa Environmental Mesonet KPAO reported observations; missing values remain NULL.'),('temperature_rank','Minimum/maximum of ERA5 7 and 8 a.m. endpoint samples; not continuous hourly extremes.'),('daylight','Minutes with standard sunrise reached (solar center above −0.833 degrees), no clouds/obstructions.')])
    assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
summary={'count':len(rows),'first':rows[0]['game_date'],'last':rows[-1]['game_date'],'era5_pairs':sum(r['era5_temp_low_f'] is not None for r in rows),'station_temp_games':sum(r['kpao_temp_low_f'] is not None for r in rows),'missing_model':[r['game_date'] for r in rows if r['era5_temp_low_f'] is None]}
for col,direction in [('era5_temp_low_f',False),('era5_temp_high_f',True),('kpao_temp_low_f',False),('kpao_temp_high_f',True),('daylight_minutes_7_to_8',False),('kpao_reported_gust_max_mph',True),('era5_wind_avg_mph',True),('era5_largest_sampled_gust_mph',True),('era5_solar_7_to_8_avg_wm2',True)]:
    summary[col]=[[r['game_date'],r[col],r['era5_temp_7_f'],r['era5_temp_8_f'],r['sunrise_local']] for r in sorted((r for r in rows if r[col] is not None),key=lambda x:x[col],reverse=direction)[:8]]
summary['model_gust_games']=sum(r['era5_largest_sampled_gust_mph'] is not None for r in rows)
summary['station_gust_games']=sum(r['kpao_reported_gust_max_mph'] is not None for r in rows)
summary['ifs_fallback_games']=[[r['game_date'],r['ifs_fallback_temp_7_f'],r['ifs_fallback_temp_8_f']] for r in rows if r['ifs_fallback_temp_7_f'] is not None]
summary['full_daylight_count']=sum(r['daylight_minutes_7_to_8']==60 for r in rows)
(out/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
print(json.dumps(summary))
