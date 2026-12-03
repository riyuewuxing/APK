import json,subprocess,hashlib
for script,fixture in [("priority_figures.mjs","fixtures.json"),("secondary_figures.mjs","secondary_fixtures.json")]:
    got=json.loads(subprocess.check_output(["node",script]))["fixtures"]
    want=json.load(open(fixture))
    assert got.keys()==want.keys()
    mismatches=[k for k in got if got[k]!=want[k]]
    if mismatches:
        print("mismatches",mismatches)
        for k in mismatches:
            a,b=got[k]["svg"],want[k]["svg"]
            i=next((i for i,(x,y) in enumerate(zip(a,b)) if x!=y),min(len(a),len(b)))
            print(k,"offset",i,"actual",a[max(0,i-40):i+100],"expected",b[max(0,i-40):i+100])
        raise AssertionError(mismatches)
    print("DETERMINISTIC_FIXTURES",script,len(got))
