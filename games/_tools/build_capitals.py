import os
import json,os,re,sys,unicodedata
HERE=os.path.dirname(os.path.abspath(__file__))
ROOT=os.path.dirname(HERE)+"/"
which=sys.argv[1]  # us | world
GEN={'south','north','united','great','republic','islands','saint','democratic','state','city','east','west','central','coast','federated','states','union','kingdom','port','fort','lake','little','rock','salt','santa','town','washington','york','jersey','mexico','hampshire','carolina','dakota','virginia','island','rhode','guinea','equatorial','principe','tome','arab','emirates','african','faso','lanka','leone','sierra','rica','costa','salvador','zealand','papua','korea','africa','arabia','saudi','timor','verde','cape','ivory','marino','vatican','herzegovina','bosnia','macedonia','czech','dominican','kitts','nevis','lucia','vincent','grenadines','antigua','barbuda','trinidad','tobago','marshall','solomon','congo','sudan'}
# City photo and stats (collected by fetch_city_media.py), attached to both decks of a capital.
MEDIA=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','_content','capitals','city_media.json'),encoding='utf-8'))
def _license_url(lic):
    l=lic.lower().strip()
    if l in('cc0','cc0 1.0'): return 'https://creativecommons.org/publicdomain/zero/1.0/'
    mm=re.match(r'cc (by(?:-sa)?) (\d\.\d)',l)
    return 'https://creativecommons.org/licenses/%s/%s/'%(mm.group(1),mm.group(2)) if mm else None
def city_block(m,reverse,cap=''):
    """reverse=True is the deck where the place is the answer: a rank naming the place waits for the reveal.
    In the forward deck the rank waits too when it names the capital (a city that shares its country's name)."""
    stats=[]
    for st in m['stats']:
        v=st['value']
        if st['label']=='Rank':
            parts=[x.strip() for x in v.split(',') if 'North America' not in x]
            v=', '.join(sorted(parts,key=lambda x:('U.S.' in x or 'United States' in x)))
            v=v.replace('the United States','the U.S.')
        row={'label':st['label'],'value':v}
        if st['label']=='Rank' and (reverse or (cap and strip(cap).lower() in strip(v).lower())): row['hide']=True
        stats.append(row)
    cr=m['credit']
    return {'image':m['image'],'imageAvif':m['imageAvif'],'alt':m['imageAlt'],'stats':stats,'wikiUrl':m['wikiUrl'],
            'credit':{'title':cr['title'].replace('File:','').rsplit('.',1)[0],'author':cr['author'],'license':cr['license'],
                      'licenseUrl':_license_url(cr['license']),'sourceUrl':cr['source'],'changes':'Cropped to 16:10, resized and converted to AVIF and WebP'}}

def strip(s): return ''.join(ch for ch in unicodedata.normalize('NFD',s) if unicodedata.category(ch)!='Mn')
def words(names,gen=True):
    out=set()
    for n in names:
        for w in re.findall(r"[a-z]+",strip(n).lower()):
            if len(w)>3: out.add(w)
    return out
def leaks(texts,ws):
    hits=[]
    for t in texts:
        low=strip(t).lower()
        hits+=[w for w in ws if re.search(r'\b'+re.escape(w)+r'\b',low)]
    return sorted(set(hits))
def load(batches):
    out=[]
    for b in batches: out+=json.load(open(f'{ROOT}_content/capitals/{b}.json'))
    return out
EDITS=[]
if which=='us':
    src=load(['us1','us2']); base={c['answer']:c for c in json.load(open(ROOT+'data/flags.json'))['cards']}
    m=json.load(open(ROOT+'data/us-map.json')); rid={r['name']:r['id'] for r in m['regions']}
    fwd_id,rev_id='statecap','capstate'; fwd_file,rev_file='capitals-us.json','capitals-us-reverse.json'; dict_file='dict-us-cities.json'; place_word='state'
else:
    src=load(['world_africa1','world_africa2','world_asia','world_europe','world_americas_oceania']); base={c['answer']:c for c in json.load(open(ROOT+'data/countries.json'))['cards']}
    fwd_id,rev_id='worldcap','capcountry'; fwd_file,rev_file='capitals-world.json','capitals-world-reverse.json'; dict_file='dict-world-cities.json'; place_word='country'
raw=json.dumps(src,ensure_ascii=False)
for a,b in EDITS:
    if a in raw:
        assert raw.count(a)==1,a; raw=raw.replace(a,b)
src=sorted(json.loads(raw),key=lambda c:c['place'])
assert sorted(c['place'] for c in src)==sorted(base), set(base)^{c['place'] for c in src}
fwd=[];rev=[];cities=set();problems=[]
_STOP=set('the a an of in on at to and is are was were it its this that here there for with from by as be has have had one two three more most than into about over after before when which who whose can could not no only also still very much many some other their his her they them all any each every just up out so if then but or while during between under near around across through first new old big small large long high great little own same such called named known made built found people country city state capital world place part name years year feet miles about nearly almost'.split())
def _tk(t): return {w for w in re.findall(r"[a-z]+",t.lower()) if w not in _STOP and len(w)>3}
def pick_extras(b,c):
    """Two clues about the place that do not repeat the city clues or the fun fact."""
    used=[_tk(x['text']) for x in c['cityClues']]+[_tk(c['funFact'])]
    out=[]
    for x in b['extraClues']+b['starterClues'][::-1]:
        t=_tk(x['text'])
        if all(len(t&u)<3 for u in used):
            out.append(x); used.append(t)
        if len(out)==2: break
    if len(out)<2: problems.append((c['place'],'could not pick 2 distinct place clues')); out=(out+b['extraClues'])[:2]
    return out
def nk(x): return re.sub(r'[^a-z0-9]+',' ',strip(x).lower()).strip()
# One spelling per city everywhere: a capital's own spelling wins over variants used as decoys.
canon={nk(c['capital']):c['capital'] for c in src}
for c in src:
    c['cityDistractors']=[canon.get(nk(x),x) for x in c['cityDistractors']]
    c['otherCities']=[canon.get(nk(x),x) for x in c.get('otherCities',[])]
    if c.get('rival'): c['rival']=canon.get(nk(c['rival']),c['rival'])
for i,c in enumerate(src,1):
    b=base[c['place']]; cap=c['capital']; al=c.get('capitalAliases',[])
    assert len(c['cityClues'])==3 and len(c['nameHints'])==2 and 3<=len(set(c['cityDistractors']))==len(c['cityDistractors'])<=6, c['place']
    assert c.get('rival') in c['cityDistractors'], (c['place'],'rival must be one of cityDistractors')
    for x in c['cityClues']+c['nameHints']:
        if len(x['text'].split())>22 or len(x['hook'].split())>3: problems.append((c['place'],'len',x['hook']))
    lowcap={strip(z).lower() for z in [cap]+al}
    if any(strip(d).lower() in lowcap for d in c['cityDistractors']): problems.append((c['place'],'distractor=capital'))
    capw=words([cap]+al)-GEN; plw=words([c['place']]+b.get('acceptedAliases',[]))-GEN
    cl=[x['hook']+' '+x['text'] for x in c['cityClues']]; nh=[x['hook']+' '+x['text'] for x in c['nameHints']]
    l1=leaks(cl,capw); l2=leaks(cl,plw); l3=leaks(nh,capw)
    if l1: problems.append((c['place'],'clue leaks capital',l1))
    if l2: problems.append((c['place'],'clue leaks place',l2))
    if l3: problems.append((c['place'],'hint leaks capital',l3))
    cities|={cap}|set(c['cityDistractors'])|set(c.get('otherCities',[]))
    f={"id":"%s_%03d"%(fwd_id,i),"answer":cap,"acceptedAliases":al,"plausibleDistractors":c['cityDistractors'],"rival":c['rival'],
       "prompt":{"lead":"What is the capital of","name":c['place'],"tail":"?"},
       "starterClues":c['cityClues'],"extraClues":c['nameHints'],"funFact":c['funFact'],"credit":None,"revealCredit":None}
    r={"id":"%s_%03d"%(rev_id,i),"answer":c['place'],"acceptedAliases":b.get('acceptedAliases',[]),"plausibleDistractors":b['plausibleDistractors'],
       "prompt":{"lead":"Which %s has the capital"%place_word,"name":cap,"tail":"?"},
       "starterClues":c['cityClues'],"extraClues":pick_extras(b,c),"funFact":c['funFact'],"credit":None,"revealCredit":None}
    m=MEDIA.get('%s:%s'%(which,c['place']))
    if m:
        f['city']=city_block(m,False,cap); r['city']=city_block(m,True)
    if which=='us':
        st=rid[c['place']]
        f.update(image=None,revealImage=None,map={"highlight":st,"star":st,"revealHighlight":st,"revealLabel":cap})
        r.update(image=None,revealImage=None,map={"outline":st,"highlight":None,"star":st,"revealHighlight":st,"revealLabel":cap})
    else:
        flag=b.get('revealImage') or b['image']; fc=b.get('revealCredit') or b['credit']
        f.update(continent=b['continent'],image=flag,imageAlt="The flag of the country named above",revealImage=None,credit=fc)
        r.update(continent=b['continent'],image=None,revealImage=flag,revealCredit=fc)
    fwd.append(f); rev.append(r)
seen={}
for x in sorted(cities,key=lambda s:(nk(s) not in canon or canon[nk(s)]!=s, s)):
    seen.setdefault(nk(x),x)
dic=sorted(seen.values(),key=lambda s:strip(s).lower())
json.dump({"id":fwd_id,"cards":fwd},open(ROOT+'data/'+fwd_file,'w'),indent=1,ensure_ascii=False)
json.dump({"id":rev_id,"cards":rev},open(ROOT+'data/'+rev_file,'w'),indent=1,ensure_ascii=False)
json.dump(dic,open(ROOT+'data/'+dict_file,'w'),indent=0,ensure_ascii=False)
print(which,len(fwd),'cards;',len(dic),'cities in dictionary;',len(problems),'problems')
for p in problems: print('  ',p)
