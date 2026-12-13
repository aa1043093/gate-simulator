import base64
import argparse
import json
import math
from pathlib import Path
import struct

import numpy as np
from appearance import Appearance, CABINET_CM, METAL_CM, PLINTH_CM, SOURCE_WIDTH

from common import ASSETS, SRC, OUTPUT, viewer_template, recordings
from gate_profiles import (extrude, horizontal_bounds, housing_skin, housing_spans, led_panel,
                           molded_leaf, outline, outside_housings, paint_for)

# Reference coordinates in the original EG40 elevation, in drawing units.
LENGTH_START, LENGTH_END, WIDTH, FLOOR = 91, 1017, 97, 521
FLAPS = [(107, 270), (838, 1001)]
default_drawing = ASSETS / "models/eg40.svg"
parser = argparse.ArgumentParser(description="Build the EG40 simulator from its orthographic drawing")
parser.add_argument("drawing",nargs="?",type=Path,default=default_drawing)
appearance = Appearance(parser.parse_args().drawing)
length = LENGTH_END - LENGTH_START
gap = .36
cabinet_width=SOURCE_WIDTH/1000
wall=cabinet_width-23/1000
palette = {
    "steel": (0.57,0.65,0.69,1), "trim": (.73,.80,.81,1),
    "dark": (.052,.081,.096,1), "window": (.072,.129,.155,1),
    "screen": (.031,.058,.072,1), "hinge": (.36,.44,.47,1),
    "green": (.12,.64,.39,1), "route-red": (1,.12,.19,1), "route-white": (1,.98,.96,1),
    "yellow": (.98,.72,.18,1), "ic": (.15,.52,.91,1),
    "emit": (.05,.95,.78,1), "receive": (.34,.56,.64,1),
    "amber": (1,.62,.19,1),
    "sensor-aperture": (.025,.029,.031,1),
    "rear-seam": (.32,.39,.42,1),
    "cabinet-joint": (.20,.24,.26,1),
    "window-led-high": (.20,.24,.26,1), "window-led-low": (.20,.24,.26,1),
    "window-led-center": (.20,.24,.26,1),
    "display-warning": (1,.08,.10,1), "display-screen": (.025,.042,.052,1),
    "plinth": (.19,.24,.28,1),
    "switch-rim": (.33,.41,.45,1), "reset-cap": (.69,.74,.77,1), "reset-down": (.48,.54,.57,1),
    "switch-cap": (.075,.085,.091,1), "switch-down": (.038,.044,.048,1),
    "inlet-wall": (.23,.27,.29,1), "inlet-floor": (.31,.34,.36,1), "inlet-slot": (.055,.066,.072,1),
    "flap-pocket": (.20,.24,.26,1),
    "flap-return": (.38,.44,.46,1),
    "flap-recess": (.11,.15,.17,1),
    "top-red": (1,.075,.065,1), "top-white": (1,.97,.94,1),
    "top-green": (.10,1,.40,1), "top-orange": (1,.58,.07,1),
    "through_light": (.12,.97,.79,.42), "reflective_light": (1,.64,.22,.47),
}
geometry = {}
flaps = {}
ticket_slots = {"tx":{},"rx":{}}
def xyz(x, y, z):
    return ((x-LENGTH_START)/length-.5, (FLOOR-y)/length, z)

def triangle(name, material, a, b, c):
    a,b,c = (np.asarray(p,dtype=float) for p in (a,b,c))
    normal = np.cross(b-a,c-a)
    size = np.linalg.norm(normal)
    if size > 1e-10:
        geometry.setdefault((name,material),[]).extend([(*p, *(normal/size)) for p in (a,b,c)])

def quad(name, material, a,b,c,d):
    triangle(name,material,a,b,c)
    triangle(name,material,a,c,d)

def box(name, material, low, high):
    a,b,c = low
    x,y,z = high
    p = [(a,b,c),(x,b,c),(x,y,c),(a,y,c),(a,b,z),(x,b,z),(x,y,z),(a,y,z)]
    for ids in [(0,3,2,1),(4,5,6,7),(0,1,5,4),(2,3,7,6),(0,4,7,3),(1,2,6,5)]:
        quad(name,material,*(p[i] for i in ids))

def pill_on_window(name, x, y, z, zone):
    material = "window-led-" + zone
    radius = 5.5
    rim = []
    for center, start in ((x+25,-math.pi/2),(x-25,math.pi/2)):
        for angle in np.linspace(start,start+math.pi,10):
            rim.append(xyz(center+radius*math.cos(angle),y+radius*math.sin(angle),z))
    for p,q in zip(rim,rim[1:]+rim[:1]):
        triangle(name,material,xyz(x,y,z),p,q)

def top_lamp(name, color, left, right, depth):
    # Each colored lens wraps over the top and both sides of the small housing.
    def point(x, t):
        return xyz(x,source_height(-3-7*math.sin(t)),depth(7*math.cos(t)/1000+wall+.0105))
    for a,b in zip(np.linspace(0,math.pi,13)[:-1],np.linspace(0,math.pi,13)[1:]):
        quad(name,"top-"+color,point(left,a),point(right,a),point(right,b),point(left,b))

def tube(name, material, start, end, radius, sides=10):
    a,b = np.array(start),np.array(end)
    axis=b-a
    axis/=np.linalg.norm(axis)
    u=np.cross(axis,(1,0,0))
    if np.linalg.norm(u)<.1:
        u=np.cross(axis,(0,1,0))
    u*=radius/np.linalg.norm(u)
    v=np.cross(axis,u)
    circle=[u*math.cos(t)+v*math.sin(t) for t in np.arange(sides)*2*math.pi/sides]
    for i, q in enumerate(circle):
        r=circle[(i+1)%sides]
        quad(name,material,a+q,a+r,b+r,b+q)
        if not material.endswith("_light"):
            triangle(name,material,a,a+r,a+q)
            triangle(name,material,b,b+q,b+r)

SOURCE_FLOOR=appearance.floor
scale_y=METAL_CM/(appearance.floor_edge*CABINET_CM)
assert math.isclose((SOURCE_FLOOR-appearance.shell_bottom(500))*scale_y*CABINET_CM, PLINTH_CM)
assert math.isclose(SOURCE_FLOOR*scale_y*CABINET_CM, METAL_CM+PLINTH_CM)
def source_height(y):
    return FLOOR-(SOURCE_FLOOR-y)*scale_y*length

def source_x(x):
    return LENGTH_START+x*length/1000

for side,name in ((-1,"TX"),(1,"RX")):
    z=lambda depth:side*(gap/2+depth)
    near,far=z(0),z(cabinet_width)
    for end,(old_left,old_right) in enumerate(FLAPS):
        reversed_end=end==1
        world_dir=(-1 if end==0 else 1)*(-side)
        pair="tx-end" if world_dir>0 else "rx-end"
        flap_name=name+f" flap {end+1}"
        hardware=f"{name} hardware {pair}"
        pivot=xyz(old_right if end==0 else old_left,FLOOR,z(.004))
        flaps[flap_name]={"pivot":(pivot[0] if side<0 else -pivot[0],0,pivot[2]),
                          "pair":pair,"closed_angle":side*world_dir*math.pi/2}

        def draw_rect(element,depth0,depth1,mesh,material):
            x,y,w,h=(float(element.get(key)) for key in ("x","y","width","height"))
            a,b=(1000-x-w,1000-x) if reversed_end else (x,x+w)
            lo,hi=sorted((z(depth0),z(depth1)))
            box(mesh,material,xyz(source_x(a),source_height(y+h),lo),
                xyz(source_x(b),source_height(y),hi))

        draw_rect(appearance.part("main-left-flap-leaf"),.004,.009,flap_name,"green")
        for part in ("outer-metal-strip","hinge-mount"):
            draw_rect(appearance.part("main-left-flap-"+part),-.004,-.0032,hardware+" front","steel")
        draw_rect(appearance.part("main-left-flap-hinge"),-.0055,-.0038,hardware+" front","hinge")
        draw_rect(appearance.part("main-left-flap-recess"),cabinet_width+.0005,
                  cabinet_width+.0012,hardware+" rear","dark")
        draw_rect(appearance.part("main-left-flap-recess"),-.0007,.0002,
                  f"{name} rear seal {pair}","steel")

    for i,zone in enumerate(("low","low","center","center","high","high"),1):
        lens=appearance.part(f"main-window-lens-{i}")[0]
        cx=source_x(float(lens.get("x"))+float(lens.get("width"))/2)
        cy=source_height(float(lens.get("y"))+float(lens.get("height"))/2)
        pill_on_window(name+" window lamps",cx,cy,z(wall-.0009),zone)
        pill_on_window(name+" rear lamps",cx,cy,near-side*.001,zone)

    roof_name=name+" roof lamp"
    lamp_plan=appearance.part("main-top-lamp-plan")
    lamp_x,_=appearance.translation(lamp_plan)
    left,right=(source_x(v) for v in (lamp_x,lamp_x+float(lamp_plan[0].get("width"))))
    lo,hi=sorted((z(wall+.002),z(wall+.019)))
    box(roof_name,"dark",xyz(left,source_height(0),lo),xyz(right,source_height(-3),hi))
    for color,lens in zip(("red","white","green","orange"),lamp_plan[2:6]):
        a=source_x(lamp_x+float(lens.get("x")))
        b=source_x(lamp_x+float(lens.get("x"))+float(lens.get("width")))
        top_lamp(roof_name,color,a,b,z)

# The depth mapping mirrored the second cabinet across the passage.
# Reverse its length axis as well to give the cabinet a 180° yaw.
# Optical ports are added separately at facing coordinates.
for key, vertices in geometry.items():
    if key[0].startswith("RX "):
        triangles = np.asarray(vertices).reshape(-1, 3, 6)
        triangles[:, :, [0, 3]] *= -1
        geometry[key] = triangles[:, [0, 2, 1], :].reshape(-1, 6).tolist()

beam_data = []

def through_beam(name, x, y, face_depth, row):
    start = (x, y, -face_depth + .002)
    end = (x, y, face_depth - .002)
    tube("TX "+row+" ports", "emit", (x, y, -face_depth - .0006), start, .004, 12)
    tube("RX "+row+" ports", "receive", (x, y, face_depth + .0006), end, .004, 12)
    if row != "window":
        # The actual dark apertures sit nearly flush with the metal panel.
        # The colored position markers above are a separate display layer.
        for side, cabinet in [(-1, "TX"), (1, "RX")]:
            z = side*(face_depth-.00075)
            angles = -side*np.arange(12)*math.tau/12
            rim = [(x+.0023*math.cos(t),y+.0023*math.sin(t),z) for t in angles]
            for a,b in zip(rim,rim[1:]+rim[:1]):
                triangle(cabinet+(" flap sensor apertures" if row=="flap" else " metal sensor apertures"),
                         "sensor-aperture", (x,y,z),a,b)
    tube(name, "through_light", start, end, .0019, 8)
    beam_data.append({
        "id": name, "row": row, "emitter": "TX", "receiver": "RX",
        "start": start, "end": end,
    })

window_depth = gap / 2 + wall
for name,(cx,cy) in appearance.sensor_centers().items():
    x,y=xyz(source_x(cx),source_height(cy),0)[:2]
    if not name.startswith("R"):
        row="flap" if name.startswith("F") else "side_panel" if name.startswith("T-L") else "window"
        face_depth = window_depth if row == "window" else gap / 2
        through_beam(name, x, y, face_depth, row)
        continue
    for side, cabinet in [(-1, "TX"), (1, "RX")]:
        beam_name = name if side < 0 else name + "-RX"
        start = (x, y, side * (window_depth - .002))
        # Extend both rays past the centerline to display their crossing.
        # Detection range is unspecified.
        horizontal_run = abs(start[2]) * 1.25
        end = (x, y + horizontal_run * math.tan(math.radians(37)), start[2] - side * horizontal_run)
        tube(cabinet + " reflective ports", "amber",
             (x, y, side * (window_depth + .0006)), start, .0045, 12)
        tube(beam_name, "reflective_light", start, end, .0027, 10)
        beam_data.append({
            "id": beam_name, "emitter": cabinet, "elevation_degrees": 37,
            "start": start, "display_end": end,
            "experimental_axes": 3 if name == "R2" else 1,
        })

wide_housing = None
covered_end = None
wide_nose = None
wide_footprints = ()
if appearance.root.find(".//*[@id='wide-main']") is not None:
    frame = appearance.part("wide-main-left-flap-wide-frame")
    recess = appearance.part("wide-main-left-flap-recess")
    leaf = appearance.part("wide-main-left-flap-leaf")
    plan = outline(appearance.part("wide-main-wide-plan-left"))
    extra = appearance.part("wide-main-left-flap-through-beam-sensors-wide-extra")
    depth = max(y for _,y in plan)/1000
    overhang = -min(x for x,_ in plan)/1000
    leaf_points = outline(leaf)
    frame_points = outline(frame)
    nose_profile=frame_points[:]
    covered_end=(min(y for _,y in nose_profile),max(y for _,y in nose_profile))
    def wide_nose(y):
        return -min(horizontal_bounds(nose_profile,y))/1000+.5
    # The original metal side continues to the opening. Only the projecting end has a rim.
    outer_x = float(appearance.part("wide-main-left-flap-hinge-mount").get("x"))+43
    frame_points = [(outer_x,frame_points[0][1]),*frame_points,(outer_x,frame_points[-1][1])]
    opening_points = outline(recess)
    wide_footprints = (opening_points,[(1000-x,y) for x,y in opening_points])
    leaf_reach = max(abs(x/1000-.5-flaps["TX flap 1"]["pivot"][0]) for x,_ in leaf_points)
    frame_paint=paint_for(palette,frame)
    rear_paint=paint_for(palette,appearance.part("wide-main-metal-body-outline"))
    mount_paint=paint_for(palette,appearance.part("wide-main-left-flap-hinge-mount"))
    ic_frame_paint=paint_for(palette,appearance.part("wide-ic-main-left-flap-wide-frame"))
    palette["wide-frame"]=palette[frame_paint]
    wide_housing = dict(overhang=overhang,depth=depth,leafReach=leaf_reach,icShell=palette[ic_frame_paint],sensors=[])
    for side,name in ((-1,"TX"),(1,"RX")):
        for index,direction in enumerate((-1,1),1):
            pair = "tx-end" if direction>0 else "rx-end"
            standard = flaps[f"{name} flap {index if side<0 else 3-index}"]
            project = lambda x,y: (-direction*(x/1000-.5),(SOURCE_FLOOR-y)*scale_y)
            z = side*gap/2
            opening=[project(x,y) for x,y in opening_points]
            housing=f"{name} wide housing {pair}"
            end="inlet" if pair==("tx-end" if side<0 else "rx-end") else "outlet"
            end_panel=f"{name} art wide-{end} fitted"
            housing_skin(triangle,quad,housing,[project(x,y) for x,y in frame_points],opening,
                         z,z+side*depth,z+side*.030,
                         "wide-frame","flap-return","flap-recess",(end_panel,direction*.5),
                         end_rim_only=True,rear_paint=rear_paint)
            extrude(triangle,quad,f"{name} wide seal {pair}","steel",opening,z+side*.004,z-side*.0018)
            for part,depth_at,material in (("hinge-mount",.0018,mount_paint),("hinge",.0049,"hinge")):
                node=appearance.part("wide-main-left-flap-"+part)
                x,y,w,h=map(lambda key:float(node.get(key)),("x","y","width","height"))
                plate=[project(a,b) for a,b in ((x,y),(x+w,y),(x+w,y+h),(x,y+h))]
                molded_leaf(triangle,quad,f"{name} wide hardware {pair}",material,plate,
                            z+side*.004,z-side*depth_at)
            wide_name = f"{name} wide flap {pair}"
            flaps[wide_name] = {**standard,"wide":True}
            molded_leaf(triangle,quad,wide_name,paint_for(palette,leaf),
                        [project(x,y) for x,y in leaf_points],z+side*.006,z-side*.004)
            x,y = project(float(extra.get("cx")),float(extra.get("cy")))
            mark = "WR" if direction>0 else "WL"
            center = (x,y,z-side*.00075)
            tube(housing,"sensor-aperture",center,(x,y,z-side*.001),
                 float(extra.get("r"))/1000,12)
            aperture = (x,y,z-side*.002)
            marker = "emit" if side<0 else "receive"
            tube(f"{name} wide sensor {pair}",marker,center,aperture,.0025,12)
            if side<0:
                wide_housing["sensors"].append(dict(id=mark,row="flap",start=aperture,end=(x,y,-aperture[2])))

through = [beam for beam in beam_data if beam.get("receiver")]
assert sum(beam["row"] == "window" for beam in through) == 16
assert sum(beam["row"] == "side_panel" for beam in through) == 6
assert sum(beam["row"] == "flap" for beam in through) == 8
assert all(beam["emitter"] == "TX" and beam["receiver"] == "RX" and
           beam["start"][2] < beam["end"][2] for beam in through)
for cabinet in ("TX", "RX"):
    assert sum(beam["emitter"] == cabinet and "display_end" in beam for beam in beam_data) == 3

# Pack positions and normals into GLB 2.0. The viewer reads this same mesh.
def optical_profile(roof):
    return [[x/1000-.5,(SOURCE_FLOOR-appearance.shell_bottom(x))*scale_y,(SOURCE_FLOOR-roof(x))*scale_y]
            for x in np.linspace(0,1000,201)]

optical_housing = dict(deck_depth=wall,mirror_rx=True,deck=optical_profile(appearance.deck_y),
                       auxiliary=optical_profile(lambda x:appearance.deck_y(x,True)),
                       rim=optical_profile(lambda x:appearance.shoulder(x,appearance.upper_radius,0)))
appearance.casing(quad,triangle,box,scale_y,cabinet_width,gap,covered_end,wide_footprints,
                  outside_housings,housing_spans)
appearance.fittings(quad,triangle,scale_y,cabinet_width,gap,wide_nose,led_panel,lambda element:paint_for(palette,element))
for side,sign in (("tx",1),("rx",-1)):
    for slot,element in (("return","main-top-return"),("inlet","main-top-inlet")):
        opening=next(node for node in appearance.part(element) if node.get("fill") in ("#171d20","#22292b"))
        x,y,w,h=map(lambda key:float(opening.get(key)),("x","y","width","height"))
        x+=w/2
        y+=h/2+appearance.plan_offset
        deck=appearance.deck_y(x)
        slope=-(appearance.deck_y(x+.5)-appearance.deck_y(x-.5))*scale_y*1000
        z=-gap/2-cabinet_width*(1-y/SOURCE_WIDTH)
        inset=appearance.inlet_depth if slot=="inlet" else 0
        ticket_slots[side][slot]={"point":[sign*(x/1000-.5),(SOURCE_FLOOR-deck)*scale_y+.002-inset,sign*z],
                                  "slope":sign*slope}
binary=bytearray()
gltf={"asset":{"version":"2.0","generator":"EG40 concept model"},
      "scene":0,"scenes":[{"nodes":[]}],"nodes":[],"meshes":[],"materials":[],
      "bufferViews":[],"accessors":[],"buffers":[{"byteLength":0}],
      "extras":{"length_unit":"relative; 1 = cabinet length",
                "cabinet_length_cm":CABINET_CM,"drawing_floor":SOURCE_FLOOR,"clear_passage_width":gap,"cabinet_width":cabinet_width,
                "speaker":[.24,.38,-gap/2],
                "display_lamp_follows_window":True,
                "wide_housing":wide_housing,"ic_only_cabinets":True,"nameplates":appearance.nameplates(scale_y),
                "rear_reflective_positions":{key:[cx/1000-.5,(SOURCE_FLOOR-cy)*scale_y]
                                             for key,(cx,cy) in appearance.rear_reflective_centers().items()},
                "tailgate_allowed_gap":0,
                "legacy_cabinet_width":WIDTH/length,
                "receiver_cabinet_yaw_relative_degrees":180,
                "notes":["Cabinet dimensions come from the EG40 elevation drawing. Passage width is provisional.",
                         "RX cabinet is rotated 180 degrees relative to TX, with its ticket inlet at the opposite end.",
                         "Three reflective emitters are mirrored across the passage at corresponding positions.",
                         "Eight through-beam paths use the specified flap positions and their longitudinal reflections."],
                "beams":beam_data, "flaps":flaps, "ticket_slots":ticket_slots,
                "passage":dict(
                    boundaryBeams=dict(tx="F1R",rx="F1L"),
                    lowerPassageBeams=dict(tx="F2R",rx="F2L"),
                    terminalBeams=dict(tx=["F1R","F3R","T1"],rx=["F1L","F3L","T16"]),
                    decisionBeams=dict(tx="T-L5",rx="T-L2"),decisionEndBeams=None,
                    reverseHeightPairs=dict(tx="R3",rx="R1"),decisionHeightPair="R2",
                    forwardHeightPairs=dict(tx=["R1","R2"],rx=["R3","R2"]),
                    fareCheckBeams=dict(tx="T-L3",rx="T-L4")),
                "optical_housing":optical_housing,"drawing_scale_y":scale_y,
                "drawing_lower_corner":[appearance.bottom_corner,appearance.lower_radius]}}
material_ids={}
for name,color in palette.items():
    material_ids[name]=len(gltf["materials"])
    mat={"name":name,"doubleSided":True,
         "pbrMetallicRoughness":{"baseColorFactor":color,"metallicFactor":.28 if name in ("steel","trim") else 0,"roughnessFactor":.58}}
    if name.startswith("top-"):
        mat["emissiveFactor"] = [c*.7 for c in color[:3]]
    if color[3]<1:
        mat.update({"alphaMode":"BLEND","emissiveFactor":[c*.45 for c in color[:3]]})
    gltf["materials"].append(mat)
nodes={}
for (name,material), values in geometry.items():
    if name not in nodes:
        idx=len(gltf["nodes"])
        if name!="cabinet joint" and " wide " not in name and " art wide-" not in name and not name.endswith(("center rear","rear lamps","auxiliary deck")):
            gltf["scenes"][0]["nodes"].append(idx)
        gltf["nodes"].append({"name":name,"mesh":idx})
        gltf["meshes"].append({"name":name,"primitives":[]})
        nodes[name]=idx
        if name in flaps:
            gltf["nodes"][idx]["translation"] = flaps[name]["pivot"]
    a=np.asarray(values,dtype="<f4")
    if name in flaps:
        a[:,:3] -= flaps[name]["pivot"]
    view=len(gltf["bufferViews"])
    gltf["bufferViews"].append({"buffer":0,"byteOffset":len(binary),"byteLength":a.nbytes,"byteStride":24,"target":34962})
    binary.extend(a.tobytes())
    pos=len(gltf["accessors"])
    gltf["accessors"].append({"bufferView":view,"byteOffset":0,"componentType":5126,"count":len(a),"type":"VEC3",
                              "min":a[:,:3].min(axis=0).tolist(),"max":a[:,:3].max(axis=0).tolist()})
    gltf["accessors"].append({"bufferView":view,"byteOffset":12,"componentType":5126,"count":len(a),"type":"VEC3"})
    gltf["meshes"][nodes[name]]["primitives"].append({"attributes":{"POSITION":pos,"NORMAL":pos+1},"material":material_ids[material]})

def animation_accessor(values, kind):
    array=np.asarray(values,dtype="<f4")
    view=len(gltf["bufferViews"])
    gltf["bufferViews"].append({"buffer":0,"byteOffset":len(binary),"byteLength":array.nbytes})
    binary.extend(array.tobytes())
    accessor={"bufferView":view,"componentType":5126,"count":len(array),"type":kind}
    if kind == "SCALAR":
        accessor.update({"min":[float(array.min())],"max":[float(array.max())]})
    gltf["accessors"].append(accessor)
    return len(gltf["accessors"])-1

times=animation_accessor([0,.55],"SCALAR")
gltf["animations"]=[]
for closing in (True,False):
    clip={"name":"Close flaps" if closing else "Open flaps","channels":[],"samplers":[]}
    for name,flap in flaps.items():
        half=flap["closed_angle"]/2
        rotations=[(0,0,0,1),(0,math.sin(half),0,math.cos(half))]
        if not closing:
            rotations.reverse()
        value=animation_accessor(rotations,"VEC4")
        clip["channels"].append({"sampler":len(clip["samplers"]),"target":{"node":nodes[name],"path":"rotation"}})
        clip["samplers"].append({"input":times,"output":value,"interpolation":"LINEAR"})
    gltf["animations"].append(clip)

gltf["buffers"][0]["byteLength"]=len(binary)
encoded=json.dumps(gltf,separators=(",",":"),ensure_ascii=False).encode()
encoded+=b" "*(-len(encoded)%4)
blob=struct.pack("<4sII",b"glTF",2,28+len(encoded)+len(binary))
blob+=struct.pack("<I4s",len(encoded),b"JSON")+encoded+struct.pack("<I4s",len(binary),b"BIN\x00")+binary
(OUTPUT/"EG40-3D.glb").write_bytes(blob)
template = viewer_template().replace("__RECORDED_AUDIO__", recordings("eg40"))
template = appearance.viewer(template, SRC / "models/eg40/appearance.js")
(OUTPUT/"EG40-3Dビューア.html").write_text(template.replace("__GLB__",base64.b64encode(blob).decode()))
print(f"{len(blob):,} bytes, {sum(len(v) for v in geometry.values())//3:,} triangles")
