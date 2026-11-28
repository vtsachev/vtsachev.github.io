import json,re,sys,collections
import os
R=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'data','')
GEN=re.compile(r"\b(zoo|children's museum|kids can|carousel|playground|splash pad|little train|aquarium|science center|water park|amusement|petting|mascot|minor league|farmers'? market|beautiful beach|friendly people|delicious|yummy|popular (snack|around)|a statue of|fun to)\b",re.I)
STOP=set('the a an of in on at to and is are was were it its this that here there for with from by as be has have had one two three more most than into about over after before when which who whose can could not no only also still very much many some other their his her they them you your our all any each every just up out so if then but or nor while during between under near around across through first second new old big small large long high great little own same such called named known made built found grows grow live lives lived people country city state capital world place part name years year feet miles about nearly almost'.split())
def toks(t): return [w for w in re.findall(r"[a-z]+",t.lower()) if w not in STOP and len(w)>3]
tot=0
for f in ['flags','countries','foods','capitals-us','capitals-us-reverse','capitals-world','capitals-world-reverse']:
    cards=json.load(open(R+f+'.json'))['cards']; issues=[]; seen={}; grams=collections.defaultdict(set)
    for c in cards:
        cl=c['starterClues']+c['extraClues']
        if len(c['starterClues'])!=3 or len(c['extraClues'])!=2: issues.append((c['answer'],'COUNT'))
        for i,x in enumerate(cl):
            t=x['text']; n=len(t.split())
            if n>22: issues.append((c['answer'],'LONG %d: %s'%(n,t)))
            if not 1<=len(x['hook'].split())<=3: issues.append((c['answer'],'HOOK: '+x['hook']))
            if GEN.search(t): issues.append((c['answer'],'GENERIC? '+t))
            if re.search(r'[.!?] [A-Z]',t) and 'U.S.' not in t and 'St.' not in t and 'D.C.' not in t and 'J.' not in t: issues.append((c['answer'],'2 SENT: '+t))
            ws=toks(t)
            for j in range(len(ws)-3):
                grams[' '.join(ws[j:j+4])].add(c['answer'])
            # same-card overlap
            for k in range(i):
                a=set(toks(cl[k]['text'])); b=set(ws)
                if len(a&b)>=4: issues.append((c['answer'],'SAME-CARD OVERLAP %s | %s || %s'%(sorted(a&b),cl[k]['text'],t)))
            ff=set(toks(c['funFact']))
            if len(ff&set(ws))>=4: issues.append((c['answer'],'FUNFACT~CLUE %s | %s || %s'%(sorted(ff&set(ws)),t,c['funFact'])))
        if len(c['funFact'].split())>34: issues.append((c['answer'],'FF LONG %d: %s'%(len(c['funFact'].split()),c['funFact'])))
    for g,a in grams.items():
        if len(a)>1: issues.append(('/'.join(sorted(a)),'CROSS-CARD 4-gram: '+g))
    print('\n==',f,len(cards),'cards',len(issues),'issues'); tot+=len(issues)
    if '-v' in sys.argv or f in sys.argv:
        for a,m in issues: print('  ',a,'|',m)
print(tot)
