from pathlib import Path
import argparse
import base64
import json
import numpy as np

# Source mesh: MakeHuman hm08, released under CC0 1.0.
# https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data/3dobjs/base.obj
parser = argparse.ArgumentParser(description="Build Touchline's skinned footballer mesh from the MakeHuman OBJ.")
parser.add_argument("source", type=Path)
parser.add_argument("destination", type=Path)
options = parser.parse_args()
source = options.source.read_text().splitlines()
dest = options.destination
vertices = []
faces = []
helpers = {}
group = ''
for line in source:
    if line.startswith('v '):
        vertices.append([float(x) for x in line.split()[1:4]])
    if line.startswith('g '):
        group = line.split()[1]
    if line.startswith('f '):
        face = [int(item.split('/')[0])-1 for item in line.split()[1:]]
        if group == 'body':
            faces.append(face)
        elif group.startswith('joint-'):
            helpers.setdefault(group[6:],set()).update(face)
vertices = np.array(vertices)
scale = .146
origin = np.array([0, -8.17, .15])

names = ['pelvis','spine-2','neck','head','l-shoulder','l-elbow','l-hand','r-shoulder','r-elbow','r-hand','l-upper-leg','l-knee','l-ankle','r-upper-leg','r-knee','r-ankle']
parents = [-1,0,1,2,1,4,5,1,7,8,0,10,11,0,13,14]
joint = np.array([vertices[list(helpers[name])].mean(0) for name in names])

def smooth(a,b,x):
    t=np.clip((x-a)/(b-a),0,1)
    return float(t*t*(3-2*t))

def assign(p):
    x,y,z=p
    ax = abs(x)
    if y > 5.65:
        return [(2,1-smooth(6.10,6.76,y)),(3,smooth(6.10,6.76,y))]
    if ax > 1.40 and y > 1.41:
        shoulder, elbow, hand = (4,5,6) if x>0 else (7,8,9)
        arm = smooth(1.39,1.95,ax)
        elbow_weight = smooth(2.83,3.47,ax)
        hand_weight = smooth(4.06,4.46,ax)
        return [(1,1-arm),(shoulder,arm*(1-elbow_weight)),(elbow,arm*elbow_weight*(1-hand_weight)),(hand,arm*elbow_weight*hand_weight)]
    if y < 1.00:
        thigh,knee,ankle=(10,11,12) if x>0 else (13,14,15)
        leg=smooth(-.43,1.0,y)
        bend=1-smooth(-4.23,-3.10,y)
        foot=1-smooth(-7.9,-7.25,y)
        return [(0,leg),(thigh,(1-leg)*(1-bend)),(knee,(1-leg)*bend*(1-foot)),(ankle,(1-leg)*bend*foot)]
    chest=smooth(1.0,3.5,y)
    neck=smooth(5.12,5.9,y)
    return [(0,1-chest),(1,chest*(1-neck)),(2,chest*neck)]

def surface(p):
    x,y,z=p
    a=abs(x)
    if y < -4.06 and y > -7.34: return 3
    if y < 1.33 and y > -2.04: return 2
    if 1.30 <= y < 6.19 and a < (2.28 if y>4.28 else 1.33):
        if y>5.55 and a<0.46 and z>0.39:
            return 0
        return 1
    return 0

positions = []
skin_ids = []
weights = []
uvs = []
indices = [[],[],[],[]]
vertex_ids = {}
for face in faces:
    center=vertices[face].mean(0)
    if center[1] < -7.30:
        continue
    mat = surface(center)
    corners=[]
    for idx in face:
        if idx not in vertex_ids:
            p=vertices[idx].copy()
            x,y,z = p
            if 0 < y < 5.65 and abs(x)<1.62:
                # Add a modest amount of room to the fabric through the torso.
                p[0] *= 1.026
                p[2] += np.sign(z-.26)*.035
            vertex_ids[idx]=len(positions)
            positions.append(np.round((p-origin)*scale*8192).astype(int).tolist())
            weighted=assign(vertices[idx])
            weighted+= [(0,0)]*(4-len(weighted))
            ids,w=zip(*weighted)
            q=np.round(np.asarray(w)*255).astype(int)
            q[np.argmax(q)] += 255-int(q.sum())
            skin_ids.append(ids)
            weights.append(q.tolist())
            # The front and back jersey share the same vertical fabric stripes.
            uvs.append([round(np.clip(.5+x/5.8,0,1)*65535),round(np.clip((y-1.15)/5.2,0,1)*65535)])
        corners.append(vertex_ids[idx])
    for i in range(1,len(corners)-1):
        indices[mat].extend([corners[0],corners[i],corners[i+1]])

def encode(values, dtype):
    return base64.b64encode(np.array(values,dtype=dtype).tobytes()).decode()

payload={
    'positions':encode(positions,'<i2'),
    'skinIds':encode(skin_ids,'u1'),
    'weights':encode(weights,'u1'),
    'uvs':encode(uvs,'<u2'),
    'indices':encode([idx for group in indices for idx in group],'<u2'),
    'counts':[len(group) for group in indices],
    'bones':np.round((joint-origin)*scale,5).tolist(),
    'parents':parents,
}
dest.write_text('// Derived from the CC0 MakeHuman hm08 base mesh. See makehuman-license.txt.\nexport default '+json.dumps(payload,separators=(',',':'))+';\n')
print(len(positions),sum(payload['counts'])//3,dest.stat().st_size)
