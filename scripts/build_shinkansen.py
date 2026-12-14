"""Build EG-7000 and EG30 from their orthographic drawings and shared simulator."""
import argparse
import base64
from collections import defaultdict
from copy import deepcopy
import io
import json
import math
from pathlib import Path
import re
import struct
import subprocess
import xml.etree.ElementTree as ET

import numpy as np
from PIL import Image

from common import ASSETS, SRC, OUTPUT, viewer_template, recordings
from passenger_lcd import passenger_lcd_assets
from gate_profiles import (extrude, horizontal_bounds, housing_skin, housing_spans, led_panel, molded_leaf,
                           outline, outside_housings, paint_for, pocket_lining)

drawings_dir = ASSETS / "models"
models = {"eg7000": ("EG-7000", "EG-7000-外形図-ワイド・フラップ埋め補足付き.svg"), "eg30": ("EG30", "EG30-外形図-ワイド・フラップ埋め補足付き.svg")}
args = argparse.ArgumentParser(description=__doc__)
args.add_argument("svg", nargs="?", type=Path)
args.add_argument("--model", choices=models, default="eg7000")
options = args.parse_args()
model_name, drawing_name = models[options.model]
drawing = options.svg or drawings_dir / drawing_name
NS = "http://www.w3.org/2000/svg"
ET.register_namespace("", NS)
svg = ET.parse(drawing).getroot()


def drawing_variant(role):
    sheet = deepcopy(svg.find(f"{{{NS}}}g[@id='{role}']"))
    prefix=f"{role}-"
    for node in sheet.iter():
        if node.get("id","").startswith(prefix):
            node.set("id",node.get("id")[len(prefix):])
        for name,value in list(node.attrib.items()):
            if f"url(#{prefix}" in value:
                node.set(name,value.replace(f"url(#{prefix}","url(#"))
    return sheet,{node.get("id"):node for node in sheet if node.get("id")}


main_sheet,groups = drawing_variant("main")
center_sheet,center_groups = drawing_variant("center")
aux_sheet,aux_groups = drawing_variant("auxiliary")
front = groups["rev18-side"]
wide_front = svg.find(".//*[@id='wide-main-rev18-side']")
blanking_panel = svg.find(".//*[@id='oneway-main-blanking-panel']")
blanking_ports = svg.find(".//*[@id='oneway-main-blanking-apertures']")
route_drawing = svg.find(".//*[@id='led-supplement']")
cover = front.find(f"{{{NS}}}g[@id='rev18-side-cover']")
flap_group = front.find(f"{{{NS}}}g[@id='rev18-side-flaps']")
sensor_bar_group = front.find(f"{{{NS}}}g[@id='rev26-flap-sensor-bars']")


def drawing_color(fill):
    return tuple(int(fill[channel:channel+2],16)/255 for channel in (1,3,5))+(1,)


cover_fill=next(node.get("fill") for node in cover
                if node.tag==f"{{{NS}}}path" and node.get("fill") not in (None,"none","#1d292f"))
view_scale = 0.793903407574626
view_x = lambda x: ((x-644)*view_scale)/924
view_y = lambda y: (613-(597.759807204+(y-809.19650063410154)*view_scale))/924
gap = 0.36
width = 180/2100
spine_width = 17.16/924
span = gap/2
shape = defaultdict(list)
flaps = {}
beams = []
slots = {}
paint = {
    "steel": (.76,.80,.82,1), "base": (.12,.17,.21,1), "window": (.098,.14,.16,1),
    "cover": drawing_color(cover_fill), "trim": (.73,.79,.82,1),
    "pocket-wall": (.40,.46,.49,1), "pocket-back": (.25,.31,.35,1),
    "wide-pocket-steel": (.37,.42,.45,1), "wide-pocket-stop": (.055,.069,.074,1),
    "wide-hinge-steel": (.52,.48,.39,1), "wide-fastener-rim": (.64,.62,.55,1),
    "lens": (.82,.86,.90,1), "inlet-wall": (.16,.20,.23,1),
    "inlet-floor": (.28,.32,.35,1), "inlet-slot": (.035,.041,.047,1),
    "flap": drawing_color(flap_group[0].get("fill")), "hinge": (.53,.64,.69,1), "cabinet-joint": (.21,.26,.28,1),
    "led": (.69,.93,.59,1), "led-screen": (.048,.063,.078,1), "ic": (.15,.52,.91,1),
    "emit": (.05,.95,.78,1), "receive": (.34,.56,.64,1), "amber": (1,.62,.19,1),
    "sensor-aperture": (.025,.029,.031,1), "top-red": (1,.075,.065,1),
    "top-white": (1,.97,.94,1), "top-green": (.10,1,.40,1), "top-orange": (1,.58,.07,1),
    "outlet-lens": (.51,.66,.56,1), "outlet-ring": (.83,.88,.89,1),
    "passenger-screen": (.205,.27,.30,1),
    "abnormal-down": (.52,.60,.63,1), "abnormal-mount": (.32,.41,.45,1), "abnormal-cap": (.60,.67,.69,1),
    "reset-rim": (.32,.41,.45,1), "reset-face": (.76,.81,.84,1),
}


def path_points(element, project=lambda x,y:(view_x(x),view_y(y))):
    """Sample the absolute path commands used by the traced outlines."""
    tokens = iter(re.findall(r"[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?", element.attrib["d"]))
    point = (0,0)
    points = []
    for cmd in tokens:
        if cmd in ("M","L"):
            point = (float(next(tokens)),float(next(tokens)))
        elif cmd == "H":
            point = (float(next(tokens)),point[1])
        elif cmd == "V":
            point = (point[0],float(next(tokens)))
        elif cmd == "C":
            p0 = point
            p1,p2,p3 = [(float(next(tokens)),float(next(tokens))) for _ in range(3)]
            points.append(tuple((a+3*b+3*c+d)/8 for a,b,c,d in zip(p0,p1,p2,p3)))
            point = p3
        elif cmd == "Q":
            p1,p2 = [(float(next(tokens)),float(next(tokens))) for _ in range(2)]
            for t in (.25,.5,.75):
                points.append(tuple((1-t)**2*a+2*t*(1-t)*b+t*t*c for a,b,c in zip(point,p1,p2)))
            point = p2
        elif cmd == "Z":
            point = points[0]
        else:
            raise ValueError(f"Unsupported profile command {cmd}")
        points.append(point)
    return np.array([project(x,y) for x,y in points])


body = path_points(next(e for e in front if e.get("fill")=="#dce3e7"))
curve = path_points(next(e for e in cover if e.get("stroke")=="#234a5d"))
left_flap = path_points(flap_group[0])
flap_groups = [left_flap, left_flap*np.array([-1,1])]
standard_pocket = front.find(f"{{{NS}}}g[@id='rev18-side-pockets']")[0]
pocket_border = outline(standard_pocket[0])
hinges = front.find(f"{{{NS}}}g[@id='rev18-side-hinges']")
hinge_upper,hinge_spine,hinge_lower = (outline(hinges[index]) for index in (3,1,6))
pocket_nose = min(x for x,_ in pocket_border)
pocket_top,pocket_bottom = min(y for _,y in pocket_border),max(y for _,y in pocket_border)
hinge_inner,hinge_root = min(x for x,_ in hinge_upper),min(x for x,_ in hinge_spine)
hinge_start,hinge_end = max(y for _,y in hinge_upper),min(y for _,y in hinge_lower)
hinge_cut = [(hinge_inner,pocket_bottom),(hinge_inner,hinge_end),(hinge_root,hinge_end),
             (hinge_root,hinge_start),(hinge_inner,hinge_start),(hinge_inner,pocket_top)]
std_open = [(view_x(x),view_y(y)) for x,y in [(pocket_nose,pocket_top),(pocket_nose,pocket_bottom),*hinge_cut]]
std_sections = tuple([(y,sign*x) for x,y in std_open] for sign in (1,-1))
foot = path_points(front[0])


def section(poly, at, axis=0):
    a, b = poly[:-1], poly[1:]
    t0,t1 = a[:,axis],b[:,axis]
    mask = (np.minimum(t0,t1)<=at)&(at<=np.maximum(t0,t1))&(t0!=t1)
    values = a[mask,1-axis]+(b[mask,1-axis]-a[mask,1-axis])*(at-t0[mask])/(t1[mask]-t0[mask])
    if not len(values):
        closest = np.argmin(abs(poly[:,axis]-at))
        return (poly[closest,1-axis],)*2
    return float(values.min()),float(values.max())


def triangle(name, material, p0,p1,p2):
    a,b,c = (np.array(p) for p in (p0,p1,p2))
    n = np.cross(b-a,c-a)
    size = np.sqrt(n @ n)
    if size > 1e-10:
        for point in (a,b,c):
            shape[name,material].append((*point,*(n/size)))


def quad(name, material, a,b,c,d):
    triangle(name, material, a,b,c)
    triangle(name, material, a,c,d)


def smooth_quad(name, material, vertices, normals):
    for index in (0,1,2,0,2,3):
        n=np.array(normals[index])
        shape[name,material].append((*vertices[index],*(n/np.linalg.norm(n))))


def box(name, material, low, high):
    x,y,z = low
    a,b,c = high
    p = [(x,y,z),(a,y,z),(a,b,z),(x,b,z),(x,y,c),(a,y,c),(a,b,c),(x,b,c)]
    for indexes in ((0,3,2,1),(4,5,6,7),(0,1,5,4),(2,3,7,6),(0,4,7,3),(1,2,6,5)):
        quad(name,material,*(p[i] for i in indexes))


xmin,xmax = body[:,0].min(),body[:,0].max()
inlet_group = groups["top-ticket-in-1"]
inlet_outline = path_points(inlet_group[0], lambda x,y:((x-539)/924,-span-width+(y-1233)/924))
ic_group = groups["top-ic-1"]
ic_dx,ic_dy = (map(float,re.fullmatch(r"translate\(([^ ]+) ([^)]+)\)",ic_group.get("transform")).groups())
               if ic_group.get("transform") else (0,0))
ic_outline = path_points(ic_group[0],lambda x,y:((x+ic_dx-539)/924,-span-width+(y+ic_dy-1233)/924))
inlet_start,inlet_end = inlet_outline[:,0].min(),inlet_outline[:,0].max()
cuts = sorted(set(np.linspace(xmin,xmax,165))|set(inlet_outline[:,0])|
              {x for profile in std_sections for _,x in profile})
sections = []
for x in cuts:
    low,high = section(body,x)
    deck = min(high,max(low,float(np.interp(x,curve[:,0],curve[:,1]))))
    sections.append((x,low,deck,high))


def deck_height(x):
    return float(np.interp(x,cuts,[row[2] for row in sections]))


outlet_guide = groups["top-exit-guidance-1"]
outlet_marks = [node for node in outlet_guide if "#c0e7ad" in (node.get("fill"),node.get("stroke"))]
outlet_bezel,outlet_well = groups["top-ticket-out-1"][:2]


def make_outlet_lamps(side, far):
    # Use the same coordinates as the panel artwork, from the far dot to the
    # outer ring around the outlet. RX gets the cabinet's usual half-turn.
    def point(u,v):
        x = (u-539)/924
        return x,deck_height(x)+.00036,far+(v-1233)/924

    def circle(cx,cy,rx,ry,angles):
        return [point(cx+rx*math.cos(t),cy+ry*math.sin(t)) for t in angles]

    for index,node in enumerate(reversed(outlet_marks)):
        name = f"{side} outlet-lamp {index}"
        kind = node.tag.rsplit("}",1)[-1]
        if kind == "circle":
            cx,cy,r = (float(node.get(key)) for key in ("cx","cy","r"))
            ring = circle(cx,cy,r,r,np.linspace(0,math.tau,20,endpoint=False))
            for a,b in zip(ring,ring[1:]+ring[:1]):
                triangle(name,"outlet-lens",point(cx,cy),b,a)
            continue
        if kind == "rect":
            x,y,w,h,r = (float(node.get(key)) for key in ("x","y","width","height","rx"))
            points = np.array([(x+w/2,y+r),(x+w/2,y+h-r)])
        else:
            coords = np.array([float(value) for value in re.findall(r"-?\d+(?:\.\d+)?",node.get("d"))])
            a,b,c = coords.reshape(3,2)
            t = np.linspace(0,1,17)[:,None]
            points = (1-t)**2*a+2*t*(1-t)*b+t**2*c
            r = float(node.get("stroke-width"))/2
        tangent = np.gradient(points,axis=0)
        offsets = np.column_stack((-tangent[:,1],tangent[:,0]))*r/np.linalg.norm(tangent,axis=1)[:,None]
        left = [point(*p) for p in points+offsets]
        right = [point(*p) for p in points-offsets]
        for i in range(len(points)-1):
            quad(name,"outlet-lens",left[i],left[i+1],right[i+1],right[i])
        for end,direction in ((0,-1),(-1,1)):
            cx,cy = points[end]
            heading = math.atan2(*tangent[end][::-1])+(math.pi if direction<0 else 0)
            cap = circle(cx,cy,r,r,np.linspace(heading-math.pi/2,heading+math.pi/2,10))
            for a,b in zip(cap,cap[1:]):
                triangle(name,"outlet-lens",point(cx,cy),b,a)

    angles = np.linspace(0,math.tau,96,endpoint=False)
    outer,inner = [circle(*(float(node.get(key)) for key in ("cx","cy","rx","ry")),angles)
                   for node in (outlet_bezel,outlet_well)]
    name = f"{side} outlet-lamp {len(outlet_marks)}"
    for i in range(len(angles)):
        j = (i+1)%len(angles)
        quad(name,"outlet-ring",outer[i],inner[i],inner[j],outer[j])


body_floor = float(body[:,1].min())


def end_skin(y, direction):
    # The foot and shell share an edge whose ordinates differ by rounding.
    return section(body,max(y,body_floor+1e-9),1)[direction>0]


end_profile = [[float(y),end_skin(y,-1),end_skin(y,1)] for y in np.linspace(foot[:,1].max(),view_y(445.9675),100)]


def add_cabinet_joint():
    half_width = .0013
    lift = .0014
    roof_lift = .0007
    floor = foot[:,1].max()
    shoulder = view_y(445.9675)

    def strip(profile):
        for (x0,y0),(x1,y1) in zip(profile,profile[1:]):
            quad("cabinet joint","cabinet-joint",(x0,y0,-half_width),
                 (x1,y1,-half_width),(x1,y1,half_width),(x0,y0,half_width))

    def raised(x,y):
        return (x*(1+lift/xmax),y+roof_lift*min(1,(y-floor)/(shoulder-floor)))

    left,right = (end_skin(shoulder,direction) for direction in (-1,1))
    roof = [(left,shoulder)]+[(x,high) for x,_,_,high in sections if left<x<right]+[(right,shoulder)]
    strip([raised(x,y) for x,y in roof])
    # Sample by height on the rounded ends to avoid cutting across the skin.
    for direction in (-1,1):
        strip([raised(end_skin(y,direction),y) for y in np.linspace(floor,shoulder,90)])


def add_reset_button(name, rect, direction):
    left,top,w,h,r = (float(rect.get(key)) for key in ("x","y","width","height","rx"))
    cy = (613-top-h/2)/924
    cz = -span-(left+w/2-1112)/924
    half_height,half_width = h/1848,w/1848

    def rounded_edge(inset, lift):
        dy,dz = half_height-inset,half_width-inset
        radius = max(r/924-inset,.0001)
        points = []
        for corner in range(4):
            start = corner*math.pi/2
            y = cy + math.copysign(dy-radius,math.cos(start+math.pi/4))
            z = cz + math.copysign(dz-radius,math.sin(start+math.pi/4))
            for angle in np.linspace(start,start+math.pi/2,5):
                py = y+radius*math.cos(angle)
                points.append((end_skin(py,direction)+direction*lift,py,z+radius*math.sin(angle)))
        return points

    rim = rounded_edge(0,.0012)
    face = rounded_edge(float(rect.get("stroke-width"))/924,.0015)
    center = (end_skin(cy,direction)+direction*.0015,cy,cz)
    for i in range(len(rim)):
        j = (i+direction)%len(rim)
        quad(name,"reset-rim",rim[i],rim[j],face[j],face[i])
        triangle(name,"reset-face",center,face[i],face[j])


def inlet_deck(side_name, near, partition, wide_cutouts, cap_back):
    def strip(name, a,b, lo0,hi0,lo1,hi1):
        cutouts = wide_cutouts if name.endswith(" svg deck") else ()
        swept_strip(name,"cover",a,b,2,lo0,hi0,lo1,hi1,1,cutouts,cap_back)
    for a,b in zip(sections,sections[1:]):
        if a[0]<inlet_start or b[0]>inlet_end:
            strip(side_name+" svg deck",a,b,partition,near,partition,near)
        else:
            a0,a1 = section(inlet_outline,min(max(a[0],inlet_start+1e-9),inlet_end-1e-9))
            b0,b1 = section(inlet_outline,min(max(b[0],inlet_start+1e-9),inlet_end-1e-9))
            strip(side_name+" svg deck",a,b,partition,a0,partition,b0)
            strip(side_name+" svg deck",a,b,a1,near,b1,near)
            strip(side_name+" svg inlet-blank",a,b,a0,a1,b0,b1)


inlet_depth=.014
inlet_x=(959.1-539)/924
inlet_z=-span-width+(1284-1233)/924
lamp_group=front.find(f"{{{NS}}}g[@id='rev18-side-lamp']")
lamp_outline = path_points(lamp_group[0][0], lambda x,y:(
    view_x(644+(1133-x)*.6219674668392151),view_y(445.9675+(y-1446)*.6219674668392151)))


def make_lens(name, far):
    start,end=lamp_outline[:,0].min(),lamp_outline[:,0].max()
    # One molded diffuser over the lamps. The division is material only.
    zones=[(.05,"lens"),(.25,"top-red"),(.46,"top-green"),(.68,"top-orange"),(.92,"top-white"),(1.,"lens")]
    z_center=far+(1241.8-1233)/924
    half_width=(1247.96-1235.64)/1848
    at=0.
    for limit,material in zones:
        edges=np.linspace(at,limit,max(3,math.ceil(60*(limit-at))))
        for t0,t1 in zip(edges,edges[1:]):
            def surface(t,z):
                x=start+(end-start)*t
                base=section(body,x)[1]
                crest=max(base,section(lamp_outline,x)[1])
                return (x,base+(crest-base)*math.sqrt(max(0,1-z*z))+.00035,z_center+z*half_width)
            for z0,z1 in zip(np.linspace(-1,1,13)[:-1],np.linspace(-1,1,13)[1:]):
                quad(name,material,surface(t0,z0),surface(t0,z1),surface(t1,z1),surface(t1,z0))
        at=limit


def sample_surface(name, material, lower, upper, z):
    for a,b in zip(sections,sections[1:]):
        quad(name,material,(a[0],a[lower],z),(b[0],b[lower],z),(b[0],b[upper],z),(a[0],a[upper],z))


def sample_pocket_side(name, lower, upper, z, wide_cutouts=()):
    bounds = [(min(x for x,_ in shape),max(x for x,_ in shape)) for shape in wide_cutouts]
    for a,b in zip(sections,sections[1:]):
        lo_x,hi_x = a[0],b[0]
        cutouts = [shape for shape,(lo,hi) in zip(wide_cutouts,bounds) if lo_x<hi and hi_x>lo]
        if cutouts:
            panel = [(lo_x,a[lower]),(hi_x,b[lower]),(hi_x,b[upper]),(lo_x,a[upper])]
            for part in outside_housings(panel,cutouts):
                for i in range(1,len(part)-1):
                    triangle(name.replace(" svg aisle"," svg wide-aisle"),"steel",
                             *((*part[j],z) for j in (0,i,i+1)))
        surface = name.replace(" svg aisle"," svg standard-aisle") if cutouts else name
        x = (lo_x+hi_x)/2
        opening = horizontal_bounds(std_sections[int(x>0)],x)
        if opening:
            cut_bottom,cut_top = opening
            bands = ((a[lower],b[lower],cut_bottom,cut_bottom),(cut_top,cut_top,a[upper],b[upper]))
        else:
            bands = ((a[lower],b[lower],a[upper],b[upper]),)
        for bot_a,bot_b,top_a,top_b in bands:
            quad(surface,"steel",(lo_x,bot_a,z),(hi_x,bot_b,z),(hi_x,top_b,z),(lo_x,top_a,z))


def sweep_normal(x,index,direction):
    profile=[row[index] for row in sections]
    left,right=max(xmin,x-.0015),min(xmax,x+.0015)
    slope=(np.interp(right,cuts,profile)-np.interp(left,cuts,profile))/(right-left)
    return (-direction*slope,direction,0)


def swept_strip(name, material, a,b,index,lo0,hi0,lo1,hi1,direction,wide_cutouts,cap_back):
    n0,n1=(sweep_normal(x,index,direction) for x in (a[0],b[0]))
    def emit(kind, start, end, clip_depth=None):
        if end-start<1e-9:
            return
        def section(t):
            x=a[0]+(b[0]-a[0])*t
            y=a[index]+(b[index]-a[index])*t
            low=lo0+(lo1-lo0)*t
            high=hi0+(hi1-hi0)*t
            if clip_depth is not None:
                high=max(low,min(high,clip_depth))
            return (x,y,low),(x,y,high)
        low_a,high_a=section(start)
        low_b,high_b=section(end)
        if low_a==high_a and low_b==high_b:
            return
        points=[low_a,high_a,high_b,low_b]
        smooth_quad(kind,material,points if direction>0 else [points[i] for i in (1,0,3,2)],
                    [n0,n0,n1,n1])
    spans = housing_spans((a[0],a[index]),(b[0],b[index]),wide_cutouts)
    cursor=0
    for begin,end in spans:
        emit(name,cursor,begin)
        emit(name.replace(" svg "," svg standard-"),begin,end)
        emit(name.replace(" svg "," svg wide-"),begin,end,cap_back)
        cursor=end
    emit(name,cursor,1)


def sweep(name, material, index, z0,z1):
    for a,b in zip(sections,sections[1:]):
        direction=1 if z1>z0 else -1
        n0,n1=(sweep_normal(x,index,direction) for x in (a[0],b[0]))
        smooth_quad(name,material,[(a[0],a[index],z0),(a[0],a[index],z1),(b[0],b[index],z1),(b[0],b[index],z0)],
                    [n0,n0,n1,n1])


def port(name, material, x,y,z,r):
    for i in range(10):
        p,q = i*math.tau/10,(i+1)*math.tau/10
        triangle(name,material,(x,y,z),(x+r*math.cos(p),y+r*math.sin(p),z),
                 (x+r*math.cos(q),y+r*math.sin(q),z))


def pocket_hinge(name, x, low, high, z):
    radius=.0055
    points=[(x+radius*math.cos(angle),z+radius*math.sin(angle))
            for angle in np.linspace(0,math.tau,17)[:-1]]
    for a,b in zip(points,points[1:]+points[:1]):
        quad(name,"wide-hinge-steel",(a[0],low,a[1]),(b[0],low,b[1]),
             (b[0],high,b[1]),(a[0],high,a[1]))
        triangle(name,"wide-fastener-rim",(x,high,z),(a[0],high,a[1]),(b[0],high,b[1]))
        triangle(name,"wide-hinge-steel",(x,low,z),(b[0],low,b[1]),(a[0],low,a[1]))


def pocket_sensor_bars(name,direction):
    if sensor_bar_group is None:
        return
    for rect in sensor_bar_group[0]:
        x,y,w,h,r = (float(rect.get(key)) for key in ("x","y","width","height","rx"))
        points = []
        for index,(px,py) in enumerate(((x+w-r,y+h-r),(x+r,y+h-r),(x+r,y+r),(x+w-r,y+r))):
            for angle in np.linspace(index*math.pi/2,(index+1)*math.pi/2,5):
                u,v=px+r*math.cos(angle),py+r*math.sin(angle)
                points.append((-direction*view_x(u),view_y(v)))
        extrude(triangle,quad,name,paint_for(paint,rect),points,pocket_back-.00015,flap_port_depth-.00015)


def panel(name, material, x,y,z, halfx,halfy):
    quad(name,material,(x-halfx,y-halfy,z),(x+halfx,y-halfy,z),
         (x+halfx,y+halfy,z),(x-halfx,y+halfy,z))


def make_ic_surface(name):
    left,right=ic_outline[:,0].min(),ic_outline[:,0].max()
    strips=sorted(set(np.linspace(left,right,30))|set(ic_outline[:,0]))
    for x0,x1 in zip(strips,strips[1:]):
        a0,a1=section(ic_outline,min(max(x0,left+1e-9),right-1e-9))
        b0,b1=section(ic_outline,min(max(x1,left+1e-9),right-1e-9))
        y0,y1=(deck_height(x)+.0012 for x in (x0,x1))
        quad(name,"ic",(x0,y0,a0),(x0,y0,a1),(x1,y1,b1),(x1,y1,b0))


near,far = -span,-span-width
pocket_back = near-.023
flap_port_depth = pocket_back+.00085
filled_flap_port_depth = near+.0028
wide_housing = None
wide_footprints = ()
if wide_front is not None:
    wide_shell = svg.find(".//*[@id='wide-main-wide-left-shell']")
    wide_leaf = svg.find(".//*[@id='wide-main-wide-left-leaf']")
    wide_cap = svg.find(".//*[@id='wide-main-wide-left-cap-rim']")
    wide_shelf = svg.find(".//*[@id='wide-main-wide-left-shelf-face']")
    wide_port = svg.find(".//*[@id='wide-main-wide-left-cap-sensor']")
    fitting = svg.find(".//*[@id='wide-main-wide-left-round-fitting']")
    slot_outline = outline(svg.find(".//*[@id='wide-main-wide-in-recess']"))
    slot_low = (613-max(y for _,y in slot_outline))/924
    slot_high = (613-min(y for _,y in slot_outline))/924
    slot_depth = max(x for x,_ in slot_outline)/924
    caution = svg.find(".//*[@id='wide-main-in-caution-1']")
    shell_outline = outline(wide_shell)
    wide_polygon = [(view_x(x),view_y(y)) for x,y in shell_outline]
    cap_lower,cap_tip = outline(wide_cap)[2:]
    shelf = outline(wide_shelf)
    shelf_start = min(x for x,_ in shelf)
    nose_top,nose_bottom = cap_tip[1],max(y for _,y in shell_outline)-1.2
    nose_levels = sorted({nose_top,nose_bottom} | {y for _,y in shell_outline if nose_top<y<nose_bottom})
    nose_cut = [(min(shelf_start,horizontal_bounds(shell_outline,y)[0]+1.2),y) for y in nose_levels]
    wide_open = [(view_x(x),view_y(y)) for x,y in [(pocket_nose,pocket_top),cap_lower,*nose_cut,
                 (shelf_start,nose_bottom),(shelf_start,pocket_bottom),*hinge_cut]]
    wide_footprints = tuple([(-direction*x,y) for x,y in wide_polygon] for direction in (-1,1))
    cap_limits = min(y for _,y in wide_polygon),max(y for _,y in wide_polygon)
    plan = outline(svg.find(".//*[@id='wide-main-wide-plan-out-outline']"))
    depth = (max(y for _,y in plan)-min(y for _,y in plan))/924
    wide_housing = dict(overhang=max(0,-min(x for x,_ in wide_polygon)-.5),depth=depth,sensors=[])
    if caution is not None:
        px,py,_,scale,*_ = map(float,re.findall(r"-?\d+(?:\.\d+)?",caution.get("transform")))
        decal = caution[0] if caution[0].tag==f"{{{NS}}}use" else caution[0][0]
        decal_width,decal_height = (float(decal.get(key))*scale for key in ("height","width"))
        caution_box = (px,py-decal_height,decal_width,decal_height)
        wide_housing["caution"] = ((px-539)/924,(px+decal_width-539)/924,
                                  near-width+(py-decal_height-1233)/924,near-width+(py-1233)/924)
    for direction in (-1,1):
        x,y = -direction*view_x(float(wide_port.get("cx"))),view_y(float(wide_port.get("cy")))
        wide_housing["sensors"].append(dict(id="W"+("R" if direction>0 else "L"),row="flap",
            start=(x,y,flap_port_depth),end=(x,y,-flap_port_depth)))
partition = far+spine_width
def wide_end_skin(y, direction):
    return -direction*horizontal_bounds(wide_polygon,min(max(y,cap_limits[0]),cap_limits[1]))[0]


add_cabinet_joint()
for side_name in ("TX","RX"):
    cabinet = side_name+" cabinet"
    side = side_name.lower()
    # All coordinates are built in TX orientation and then rotated for RX.
    sample_pocket_side(side_name+" svg aisle",1,2,near,wide_footprints)
    sample_surface(side_name+" svg window","window",2,3,partition)
    sample_surface(side_name+" svg rear","steel",1,3,far)
    sample_pocket_side(side_name+" svg center-rear",1,3,far)
    cap_back = near-depth if wide_housing else near
    inlet_deck(side_name,near,partition,wide_footprints,cap_back)
    sweep(side_name+" svg deck","trim",3,partition,far)
    for a,b in zip(sections,sections[1:]):
        swept_strip(side_name+" svg underside","steel",a,b,1,far,near,far,near,-1,wide_footprints,cap_back)
    box(cabinet,"base",(foot[:,0].min(),0,far),(foot[:,0].max(),foot[:,1].max(),near))
    # The end decals follow the lower part of the traced rounded body.
    for end, direction in (("in",1),("out",-1)):
        bottom,top = foot[:,1].max(),view_y(445.9675)
        rows = sorted(set(np.linspace(bottom,top,60))|{y for y in (cap_limits if wide_housing else ()) if bottom<y<top})
        for y0,y1 in zip(rows,rows[1:]):
            x0 = end_skin(y0,direction)+direction*.0006
            x1 = end_skin(y1,direction)+direction*.0006
            covered=wide_housing and cap_limits[0]<=y0 and y1<=cap_limits[1]
            bands=(((near-depth,far,end),(near,near-depth,"under-cap-"+end)) if covered else ((near,far,end),))
            for z0,z1,kind in bands:
                quad(side_name+" svg "+kind,"steel",(x0,y0,z0),(x0,y0,z1),(x1,y1,z1),(x1,y1,z0))
    for polygon in flap_groups:
        start,end = polygon[:,0].min(),polygon[:,0].max()
        heel = end if end<0 else start
        direction = -1 if end<0 else 1
        world_end = direction*(1 if side_name=="TX" else -1)
        pair = "tx-end" if world_end>0 else "rx-end"
        flap_name = side_name+" flap "+pair
        pivot = (heel,0,near-.004)
        flaps[flap_name] = {"pivot":pivot if side_name=="TX" else (-pivot[0],0,-pivot[2]),
                            "pair":pair,"closed_angle":world_end*math.pi/2*(1 if side_name=="RX" else -1)}
        extrude(triangle,quad,flap_name,"flap",list(map(tuple,polygon[:-1])),near-.006,near-.002)
        for y in (polygon[:,1].min(),polygon[:,1].max()-.020):
            box(side_name+" hardware "+pair+" front","hinge",(heel-.005,y+.001,near-.013),
                (heel+.005,y+.017,near-.0015))

    for direction in (-1,1):
        world_end = direction*(1 if side_name=="TX" else -1)
        pair = "tx-end" if world_end>0 else "rx-end"
        def projected(element):
            return [(-direction*view_x(x),view_y(y)) for x,y in outline(element)]

        opening = [(-direction*x,y) for x,y in std_open]
        pocket_lining(triangle,quad,f"{side_name} standard flap pocket {pair}",opening,
                      near,pocket_back,"pocket-wall","pocket-back",bevel=1)
        pocket_sensor_bars(f"{side_name} pocket sensor bars {pair}",direction)
        if wide_housing:
            housing = f"{side_name} wide housing {pair}"
            leaf = projected(wide_leaf)
            bottom,top = min(y for _,y in leaf),max(y for _,y in leaf)
            mx,my = -direction*view_x(float(fitting.get("cx"))),view_y(float(fitting.get("cy")))
            opening = [(-direction*x,y) for x,y in wide_open]
            cap = f"{side_name} svg wide-cap-{'in' if direction>0 else 'out'}"
            housing_skin(triangle,quad,housing,projected(wide_shell),opening,
                         near+.001,near-depth,pocket_back,paint_for(paint,wide_shell),"pocket-wall","wide-pocket-steel",
                         (cap,direction*.5),bevel=1,slot=(slot_low,slot_high,near-slot_depth))
            port(housing,"wide-fastener-rim",mx,my,pocket_back+.0014,.006)
            port(housing,"wide-pocket-steel",mx,my,pocket_back+.0017,.0046)
            extrude(triangle,quad,housing,paint_for(paint,wide_shelf),projected(wide_shelf),near+.001,near+.0015)
            regular = flaps[f"{side_name} flap {pair}"]
            name = f"{side_name} wide flap {pair}"
            flaps[name] = {**regular,"wide":True}
            molded_leaf(triangle,quad,name,paint_for(paint,wide_leaf),leaf,near-.007,near+.003)
            hinge_x = regular["pivot"][0]*(1 if side_name=="TX" else -1)
            hardware = f"{side_name} wide hardware {pair}"
            for low in (bottom+.004,top-.020):
                pocket_hinge(hardware,hinge_x,low,low+.016,near-.0035)
            box(hardware,"wide-pocket-stop",(hinge_x-.005,my-.0038,near-.009),
                (hinge_x+.005,my+.0038,near+.0012))
            x,y = -direction*view_x(float(wide_port.get("cx"))),view_y(float(wide_port.get("cy")))
            port(housing,"sensor-aperture",x,y,pocket_back+.0005,float(wide_port.get("r"))*view_scale/924)
            port(f"{side_name} wide sensor {pair}","emit" if side_name=="TX" else "receive",x,y,flap_port_depth,.002)
            if direction>0 and caution is not None:
                x0,x1,z0,z1 = wide_housing["caution"]
                profile = [(y,x) for x,y in projected(wide_shell)]
                y0,y1 = (horizontal_bounds(profile,x)[1]+.00045 for x in (x0,x1))
                quad(side_name+" svg wide-caution","steel",(x0,y0,z0),(x0,y0,z1),(x1,y1,z1),(x1,y1,z0))

        if blanking_panel is not None:
            if wide_housing:
                extrude(triangle,quad,f"{side_name} wide seal {pair}",paint_for(paint,blanking_panel),
                        opening,near-.004,near+.001)
            panel_name=f"{side_name} blanking {pair}"
            extrude(triangle,quad,panel_name,paint_for(paint,blanking_panel),projected(blanking_panel),
                    near+.0008,near+.0025)
            for mark in blanking_ports:
                port(panel_name,"sensor-aperture",-direction*view_x(float(mark.get("cx"))),
                     view_y(float(mark.get("cy"))),near+.0027,float(mark.get("r"))*view_scale/924)

    for position,label in (("in","near"),("out","far")):
        mount=front.find(f".//*[@id='switch-{label}-monitor']")
        sx,sy=map(float,re.match(r"translate\(([^ ]+) ([^)]+)\)",mount.get("transform")).groups())
        rim=mount.find(f"{{{NS}}}rect")
        half=float(rim.get("width"))*view_scale/1848
        x,y=view_x(sx),view_y(sy)
        name=f"{side_name} abnormal {position}"
        box(name,"abnormal-mount",(x-half,y-.002,near-.0005),(x+half,y,near+.005))
        box(name,"abnormal-cap",(x-half*.50,y-.0034,near+.0007),(x+half*.50,y-.0019,near+.0039))
        box(name,"abnormal-down",(x-half*.50,y-.0026,near+.0007),(x+half*.50,y-.0013,near+.0039))

    # Dynamic parts sit over the artwork at the positions recorded by the SVG.
    ticket_sources = {"inlet":(959.1,1284),"return":(284.68,1281.18)}
    for slot,(x_svg,y_svg) in ticket_sources.items():
        x = (x_svg-539)/924
        z = far+(y_svg-1233)/924
        slope = (deck_height(x+.001)-deck_height(x-.001))/.002
        sign = 1 if side_name=="TX" else -1
        y = deck_height(x)+.002 if slot=="return" else deck_height(x)-inlet_depth+.0011
        slots.setdefault(side,{})[slot] = {"point":[sign*x,y,sign*z],"slope":sign*slope}
    inlet_name=side_name+" svg inlet-recess"
    def throat(x,z): return (inlet_x+(x-inlet_x)*.62,inlet_z+(z-inlet_z)*.76)
    for a,b in zip(inlet_outline,inlet_outline[1:]):
        a1,b1=throat(*a),throat(*b)
        upper=lambda p:(p[0],deck_height(p[0]),p[1])
        lower=lambda p:(p[0],deck_height(p[0])-inlet_depth,p[1])
        quad(inlet_name,"inlet-wall",upper(a),upper(b),lower(b1),lower(a1))
        triangle(inlet_name,"inlet-floor",lower((inlet_x,inlet_z)),lower(a1),lower(b1))
    quad(inlet_name,"inlet-slot",*[(x,deck_height(x)-inlet_depth+.00045,z)
        for x,z in ((inlet_x-.0015,inlet_z-.013),(inlet_x-.0015,inlet_z+.013),
                    (inlet_x+.0015,inlet_z+.013),(inlet_x+.0015,inlet_z-.013))])
    make_ic_surface(cabinet)
    make_outlet_lamps(side_name,far)
    for position in ("in","out"):
        screen=next(node for node in groups[f"top-{position}-display-1"] if node.get("class")=="monitor-active-area")
        left,top,w,h=(float(screen.get(key)) for key in ("x","y","width","height"))
        x0,x1=(left+.4-539)/924,(left+w-.4-539)/924
        z0,z1=far+(top+.4-1233)/924,far+(top+h-.4-1233)/924
        screen_cuts=[x0]+[x for x in cuts if x0<x<x1]+[x1]
        for a,b in zip(screen_cuts,screen_cuts[1:]):
            quad(side_name+" passenger screen "+position,"passenger-screen",*
                 [(x,deck_height(x)+.0008,z) for x,z in ((a,z0),(a,z1),(b,z1),(b,z0))])

    if route_drawing is not None:
        def route_dots(path):
            return [(float(x)+float(r),float(y),float(r)) for x,y,r in
                    re.findall(r"M([\d.]+) ([\d.]+)a([\d.]+)",path.get("d"))]
        states=defaultdict(list)
        for symbol,state in (("arrow","arrow"),("cross","reset-cross"),("stop","stop")):
            active=route_drawing.find(f".//*[@id='led-display-{symbol}']")[-1][1]
            material=paint_for(paint,active)
            for u,v,_ in route_dots(active):
                states[u,v].append((state,material))
        for variant,prefix in (("standard",""),("wide","wide-")):
            route = svg.find(f".//*[@id='{prefix}main-in-route-1']")
            if route is None:
                continue
            transform = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?",route.get("transform"))]
            tx,ty = transform[:2]
            sx,sy = transform[2:] or (1,1)
            def route_point(u,v,lift):
                y=(613-ty-sy*v)/924
                z=near-(tx+sx*u-1112)/924
                x=wide_end_skin(y,1) if variant=="wide" else end_skin(y,1)
                return (x+lift,y,z)
            frame,field,matrix=route
            dots=[dot for group in matrix for dot in route_dots(group)]
            vertices_y = (y for _,y in wide_polygon) if variant=="wide" else (row[0] for row in end_profile)
            rows = [(613-ty-y*924)/sy for y in vertices_y]
            led_panel(triangle,quad,side_name+" led-panel "+variant,route_point,frame,field,dots,states,
                      (paint_for(paint,frame),paint_for(paint,field),paint_for(paint,matrix[0])),rows)
    else:
        def led_point(z,v,lift): return (end_skin(v,1)+lift,v,z)
        # The logical indicator uses the shared operating and reset states.
        y = (613-348.2)/924
        z = near-(1142.8-1112)/924
        scale = 1/924
        half_screen = 19.5*scale
        screen_rows = np.linspace(y-half_screen,y+half_screen,13)
        for lo,hi in zip(screen_rows,screen_rows[1:]) :
            quad(side_name+" route display","led-screen",led_point(z-half_screen,lo,.001),
                 led_point(z-half_screen,hi,.001),led_point(z+half_screen,hi,.001),led_point(z+half_screen,lo,.001))
        pts = [(0,18.56),(17.16,1.4),(7.04,1.4),(7.04,-17.96),(-7.04,-17.96),(-7.04,1.4),(-17.16,1.4)]
        for a,b,c in ((0,1,6),(2,3,4),(2,4,5)):
            triangle(cabinet,"led",*[led_point(z-pts[i][0]*scale,y+pts[i][1]*scale,.0019) for i in (a,b,c)])

    make_lens(side_name+" roof lamp",far)
    for end, direction in (("in",1),("out",-1)):
        for button in groups["in-reset-buttons-24"]:
            position=button.get("id").split("-")[-1]
            add_reset_button(f"{side_name} {end} {position} reset button",button[0],direction)

for (name,material), vertices in shape.items():
    if name.startswith("RX "):
        values = np.array(vertices).reshape(-1,3,6)
        values[:,:,[0,2,3,5]] *= -1
        shape[name,material] = list(map(tuple,values.reshape(-1,6)))


def through(id,x,y,row,depth):
    z = flap_port_depth if row=="flap" else -depth+.002
    a,b = [x,y,z],[x,y,-z]
    beams.append(dict(id=id,row=row,emitter="TX",receiver="RX",start=a,end=b))
    if row in ("window","metal"):
        for side,z,kind in (("TX",a[2],"emit"),("RX",b[2],"receive")):
            port(side+" "+row+" ports",kind,x,y,z,.003 if row=="window" else .0025)
            if row=="metal":
                port(side+" sensor apertures","sensor-aperture",x,y,math.copysign(depth-.0005,z),.0018)
    if row=="flap":
        for side,z,kind in (("TX",a[2],"emit"),("RX",b[2],"receive")):
            panel(side+" flap ports",kind,x,y,z,.0024,.0014)


positions = json.loads((ASSETS/"sensors/eg7000.json").read_text())["sensors"]
for sensor in positions:
    name = sensor["id"]
    x = sensor["x_mm"]/2100-.5
    y = (1050-sensor["y_mm"])/2100
    if name.startswith("T"):
        through(name,x,y,"window",-partition)
    else:
        for side,sign in (("TX",-1),("RX",1)):
            z = sign*(-partition-.003)
            run = abs(z)*1.25
            beams.append(dict(id="R"+str(int(name[1:]))+("-RX" if side=="RX" else ""),
                              emitter=side,elevation_degrees=37,start=[x,y,z],experimental_axes=3,
                              display_end=[x,y+run*math.tan(math.radians(37)),z-sign*run]))
            port(side+" reflective ports","amber",x,y,z,.0035)

# The two visible holes in the rev. 26 metal panel are the paired decision inputs.
service = front.find(f"{{{NS}}}g[@id='rev18-side-service']")
sensor_mark = next(e for e in service if e.get("fill")=="#465760" and " a " in e.get("d",""))
_, x_left,y_hole,*_ = sensor_mark.get("d").split()
sensor_x = abs(view_x(float(x_left)+2))
for name,x in (("M1",sensor_x),("M2",-sensor_x)):
    through(name,x,view_y(float(y_hole)),"metal",span)

bars = front.find(f"{{{NS}}}g[@id='rev26-flap-sensor-bars']")
bar_centers = sorted({(float(e.get("cy")),float(e.get("cx"))) for e in bars[0] if e.tag==f"{{{NS}}}circle"},
                     key=lambda point:(-point[0],point[1]))
if blanking_ports is not None:
    flap_ports=sorted((float(e.get("cy")),float(e.get("cx"))) for e in blanking_ports)
    flap_ports.sort(key=lambda point:(-point[0],point[1]))
elif len(bar_centers)==4:
    flap_ports=bar_centers
else:
    # Older revisions contain the rails without apertures.
    bar_rows = sorted(bars[0].findall(f"{{{NS}}}rect"),key=lambda bar:float(bar.get("y")),reverse=True)
    flap_ports=[(float(bar.get("y"))+float(bar.get("height"))/2,float(bar.get("x"))+float(bar.get("width"))*fraction)
                for bar in bar_rows for fraction in (.07,.70)]
for number,(y,x) in enumerate(flap_ports,1):
    magnitude=abs(view_x(x))
    for suffix,direction in (("R",1),("L",-1)):
        through(f"F{number}{suffix}",direction*magnitude,view_y(y),"flap",span)

# The appendix locates the rear reflective modules in the mirrored elevation.
# The through-beam aperture coordinates are shared with the opposing front.
rear_appendix=svg.find(f"{{{NS}}}g[@id='center-rear-sensor-appendix']")
rear_reflective_positions={}
rear_window=center_groups["rev18-rear"].find(f"{{{NS}}}g[@id='rev26-center-rear-window']")
modules=next((group for group in rear_window if len(group)==5 and all(child.get("transform") for child in group)),None) if rear_window is not None else None
if modules is not None:
    # The module outlines are reference markings. Use their center for the
    # optical port, then remove the artwork from the rendered cabinet.
    for number,module in enumerate(reversed(modules),1):
        match=re.match(r"translate\(([^ ]+) ([^)]+)\)",module.get("transform"))
        x,y=map(float,match.groups())
        rear_reflective_positions[f"R{number}"]=[-view_x(x),view_y(y)]
    rear_window.remove(modules)
elif rear_appendix is not None:
    guide_lines=[line for line in rear_appendix.findall(f"{{{NS}}}line") if line.get("y1")=="137"]
    for number,line in enumerate(reversed(guide_lines),1):
        x=(float(line.get("x2"))-38)/.79
        y=(float(line.get("y2"))+52)/.79
        rear_reflective_positions[f"R{number}"]=[-view_x(x),view_y(y)]

body_bin = bytearray()
optical_housing=dict(deck_depth=width-spine_width,mirror_rx=True,
                     deck=[(x,low,deck) for x,low,deck,high in sections],
                     rim=[(x,low,high) for x,low,deck,high in sections])
decision_beams=dict(tx="M1",rx="M2")
# Project the center of the grille using the same texture coordinates as the
# aisle-side drawing. The RX cabinet mirrors the TX orientation at runtime.
grille=front.find(f"{{{NS}}}g[@id='rev18-side-speaker']")
grille_x,grille_y=map(float,re.match(r"translate\(([^ ]+) ([^)]+)\)",grille.get("transform")).groups())
speaker=[(grille_x-77)/924-.5,(613-grille_y)/924,-span]
passage=dict(
    boundaryBeams=dict(tx="F1R",rx="F1L"),
    lowerPassageBeams=dict(tx="F2R",rx="F2L"),
    terminalBeams=dict(tx=["F1R","F3R","T24"],rx=["F1L","F3L","T01"]),
    decisionBeams=decision_beams,decisionEndBeams=dict(tx="M2",rx="M1"),
    reverseHeightPairs=dict(tx="R1",rx="R5"),decisionHeightPair="R3",
    forwardHeightPairs=dict(tx=["R5","R4","R3"],rx=["R1","R2","R3"]),
    fareCheckBeams=decision_beams)
def drawing_nameplates():
    result = {}
    for role,groups_for_role in (("main",groups),("center",center_groups),("aux",aux_groups)):
        ends = {}
        for end,projection,x0 in (("inlet","in",1112),("outlet","out",1320)):
            group = groups_for_role.get(f"{projection}-machine-number")
            if group is None:
                continue
            plates = []
            for plate in group:
                x,y = map(float,re.fullmatch(r"translate\(([^ ]+) ([^)]+)\)",plate.get("transform")).groups())
                contour = [float(value) for value in re.findall(r"-?\d+(?:\.\d+)?",plate[0].get("d"))]
                z = ((x-x0)/924-width/2) * (-1 if projection=="in" else 1)
                plates.append(dict(z=z,y=(613-y)/924,halfWidth=abs(contour[0])/924,
                                   height=2*abs(contour[3])/924,glyphHeight=float(plate[1].get("font-size"))/924))
            if plates:
                first = max(plates,key=lambda plate:plate["z"])
                for plate in plates:
                    plate["front"] = plate is first
                ends[end]=plates
        result[role]=ends
    return result


gltf = dict(asset=dict(version="2.0",generator=f"{model_name} SVG simulator"),
            scene=0,scenes=[{"nodes":[]}],nodes=[],meshes=[],materials=[],buffers=[],
            bufferViews=[],accessors=[],extras=dict(cabinet_length_cm=210,clear_passage_width=gap,cabinet_width=width,speaker=speaker,
            source_revision=26,source_drawing=drawing.name,nameplates=drawing_nameplates(),wide_housing=wide_housing,entrance_fill=blanking_panel is not None,tailgate_allowed_gap=1,breakthrough_alarm=True,station_shinkansen=True,
            shinkansen_operator="east" if options.model=="eg30" else "central",
            receipt_combination_error=True,
            monitor_alarm_intervals=[.45,1.2],
            rear_reflective_positions=rear_reflective_positions,
            admission_return_sensor="R5",
            beams=beams,passage=passage,flaps=flaps,ticket_slots=slots,end_profile=end_profile,
            outlet_lamp_count=len(outlet_marks)+1,
            filled_flap_port_lift=filled_flap_port_depth-flap_port_depth,
            reset_roof_lamps=True,reset_led="reset-cross",optical_housing=optical_housing,wallet_follows_window_top=True,wallet_fast_points=True,
            # JR East's published Shinkansen standard gives the provisional timings.
            magnetic_batch_ms=[700,2100,3000,3500]))
for name,color in paint.items():
    gltf["materials"].append(dict(name=name,doubleSided=True,pbrMetallicRoughness=dict(baseColorFactor=color)))
materials = {name:i for i,name in enumerate(paint)}
mesh_ids = {}
for (name,material), data in shape.items():
    if not data:
        continue
    if name not in mesh_ids:
        idx = mesh_ids[name] = len(gltf["meshes"])
        gltf["scenes"][0]["nodes"].append(idx)
        gltf["nodes"].append(dict(mesh=idx,name=name))
        gltf["meshes"].append(dict(name=name,primitives=[]))
    mesh = gltf["meshes"][mesh_ids[name]]
    values = np.array(data,dtype="<f4")
    if name in flaps:
        values[:,:3] -= flaps[name]["pivot"]
    idx = len(gltf["bufferViews"])
    gltf["bufferViews"].append(dict(buffer=0,byteOffset=len(body_bin),byteLength=values.nbytes,byteStride=24,target=34962))
    body_bin.extend(values.tobytes())
    pos = len(gltf["accessors"])
    for offset in (0,12):
        accessor = dict(bufferView=idx,byteOffset=offset,componentType=5126,count=len(values),type="VEC3")
        if offset==0:
            accessor.update(min=values[:,:3].min(axis=0).tolist(),max=values[:,:3].max(axis=0).tolist())
        gltf["accessors"].append(accessor)
    mesh["primitives"].append(dict(attributes=dict(POSITION=pos,NORMAL=pos+1),material=materials[material]))
gltf["buffers"] = [dict(byteLength=len(body_bin))]
model_json = json.dumps(gltf,separators=(",",":")).encode()
model_json += b" "*(-len(model_json)%4)
glb = (struct.pack("<4sII",b"glTF",2,28+len(model_json)+len(body_bin))+
       struct.pack("<I4s",len(model_json),b"JSON")+model_json+
       struct.pack("<I4s",len(body_bin),b"BIN\x00")+body_bin)


def art(sheet, crop, size, nodes, remove=()):
    x,y,w,h = crop
    root = ET.Element(f"{{{NS}}}svg",dict(width=str(size[0]),height=str(size[1]),
                      viewBox=f"{x} {y} {w} {h}",preserveAspectRatio="none"))
    root.append(deepcopy(sheet.find(f"{{{NS}}}defs")))
    for node in nodes:
        cloned = deepcopy(node)
        for parent in cloned.iter():
            for child in list(parent):
                name=child.get("id","")
                if name in remove or name.endswith(("-visible-flap","wide-in-sleeve","wide-out-sleeve","rev26-flap-sensor-bars")):
                    parent.remove(child)
        if cloned.get("id") in ("rev18-side","rev18-rear"):
            main_outline = next(child.get("d") for child in cloned if child.get("fill")=="#dce3e7")
            for child in list(cloned):
                if child.get("fill")=="none" and child.get("d")==main_outline:
                    cloned.remove(child)
            side_cover = cloned.find(f"{{{NS}}}g[@id='rev18-side-cover']")
            if side_cover is not None:
                for child in list(side_cover):
                    if child.get("stroke") in ("#234a5d","#536e7a") and len(child.get("d",""))>10000:
                        side_cover.remove(child)
        if cloned.get("id") in ("top-envelope-1","top-deck-1","top-back-rim-1","in-body-1","out-body-1",
                                "in-cover-1","out-cover-1","in-back-rim-1","out-back-rim-1"):
            for child in cloned:
                child.set("stroke","none")
        if cloned.get("id")=="top-ticket-in-1":
            for child in list(cloned)[:-2]:
                cloned.remove(child)
        if cloned.get("id")=="top-exit-guidance-1":
            del cloned[1:]
        if cloned.get("id")=="top-ticket-out-1":
            cloned[0].set("fill","none")
            cloned[1].set("stroke","none")
        if cloned.get("id")=="in-route-1":
            if route_drawing is not None:
                continue
            del cloned[1:]
            cloned[0].set("fill","#536a75")
        root.append(cloned)
    raster = subprocess.run(["rsvg-convert","--format=png"],input=ET.tostring(root),check=True,capture_output=True).stdout
    image = Image.open(io.BytesIO(raster)).convert("RGBA")
    buffer = io.BytesIO()
    image.save(buffer,format="PNG",optimize=True)
    return "data:image/png;base64,"+base64.b64encode(buffer.getvalue()).decode()


def side_art(sheet, drawings, face, y, remove):
    return art(sheet,(77,y,924,462),(2048,1024),[drawings[face]],remove)


def deck_art(sheet, drawings):
    excluded = ("top-1","top-hidden-flaps-1","top-window-edge-1","top-lamp-1")
    return art(sheet,(77,1233,924,79.2),(2048,256),
               [g for name,g in drawings.items() if name.startswith("top-") and name not in excluded])


def end_art(sheet, drawings, end, x):
    return art(sheet,(x,151,79.2,462),(256,1024),
               [g for name,g in drawings.items() if name.startswith(end+"-")
                and name not in (end+"-1","in-reset-buttons-24",end+"-machine-number")])


artwork = {
    "aisle":side_art(main_sheet,groups,"rev18-side",151,("rev18-side-flaps","rev18-side-lamp","abnormal-display-switches")),
    "rear":side_art(main_sheet,groups,"rev18-rear",710,("rev18-rear-lamp",)),
    "center-rear":side_art(center_sheet,center_groups,"rev18-rear",710,
                           ("rev18-rear-lamp","rev18-side-flaps-center-rear")),
    "deck":deck_art(main_sheet,groups),
    "in":end_art(main_sheet,groups,"in",1112),
    "out":end_art(main_sheet,groups,"out",1320),
    "aux-aisle":side_art(aux_sheet,aux_groups,"rev18-side",151,("rev18-side-flaps",)),
    "aux-rear":side_art(aux_sheet,aux_groups,"rev18-rear",710,()),
    "aux-deck":deck_art(aux_sheet,aux_groups),
    "aux-in":end_art(aux_sheet,aux_groups,"in",1112),
    "aux-out":end_art(aux_sheet,aux_groups,"out",1320),
}
for role,sheet,drawings in (("center",center_sheet,center_groups),):
    for end,x in (("in",1112),("out",1320)):
        artwork[role+"-"+end] = end_art(sheet,drawings,end,x)
if wide_front is not None:
    if caution is not None:
        artwork["wide-caution"] = art(main_sheet,caution_box,(128,128),[caution])
    for role in ("main","center","auxiliary"):
        sheet,drawings = drawing_variant("wide-"+role)
        badge = "wide-"+role+"-"
        artwork[badge+"aisle"] = side_art(sheet,drawings,"rev18-side",151,(
            "rev18-side-flaps","rev18-side-lamp","abnormal-display-switches"))
        artwork[badge+"deck"] = deck_art(sheet,drawings)
        if role=="center":
            window=drawings["rev18-rear"].find(f"{{{NS}}}g[@id='rev26-center-rear-window']")
            if window is not None:
                marks=next((group for group in window if len(group)==5 and all(child.get("transform") for child in group)),None)
                if marks is not None:
                    window.remove(marks)
        artwork[badge+"rear"] = side_art(sheet,drawings,"rev18-rear",710,(
            "rev18-rear-lamp","rev18-side-flaps-center-rear"))
        for end,x in (("in",1112),("out",1320)):
            artwork[badge+end] = end_art(sheet,drawings,end,x)
source = viewer_template()


def replace(old,new):
    global source
    if old not in source:
        raise ValueError(f"Missing viewer integration point: {old}")
    source = source.replace(old,new,1)



source = source.replace("EG40",model_name).replace("eg40-",options.model+"-")
replace("__RECORDED_AUDIO__",recordings(options.model))
replace("__GLB__",base64.b64encode(glb).decode())
replace("磁気券・IC対応　／　QRなし",("JR東日本 新幹線" if options.model=="eg30" else "JR東海 東海道新幹線")+"　磁気券・IC対応")
replace("タッチ音・チャイム音・警報音を鳴らす","タッチ音・チャイム音・警報音・案内音声を鳴らす")
replace("処理未了は短い5連音です。","処理未了は短い5連音です。警報は別に鳴り、チャイム音のあとに再タッチを案内します。")
replace('<option id="test-blank-ticket" value="blank">白紙券</option>', '')
replace('<option value="invalid">無効券</option>',
        '<option value="invalid">無効券</option><option value="expired">有効期間外のきっぷ</option>'
        '<option value="combine">在来線のきっぷのみ</option>')
replace('<option value="entered">あり</option></select></label>',
        '<option value="entered">あり（改札に合わせる）</option>'
        '<option value="conventional">在来線の入場記録</option>'
        '<option value="shinkansen">新幹線の入場記録</option></select></label>')
replace('<option value="single">普通乗車券</option>',
        '<option value="single">普通乗車券</option>'
        '<option value="combined">新幹線の乗車券・特急券（一体型）</option>'
        '<option value="express">新幹線特急券</option>'
        '<option value="connecting-base">乗継区間の乗車券</option>'
        '<option value="connecting-express">乗継区間の特急券</option>')
replace('<option value="declined">利用不可（ピー）</option>',
        '<option value="declined">利用不可（ピー）</option><option value="multiple-cards">ICカードが多すぎる</option>'
        '<option value="missing-shinkansen">新幹線のきっぷがない</option>')
replace('<label>発行するきっぷの入場記録',
        '<label>発行枚数 <select id="magnetic-count">'+
        "".join(f'<option value="{n}">{n}枚</option>' for n in range(1,5))+
        '</select></label>\n<label>発行するきっぷの入場記録')
replace("中央大塚口","新幹線改札")
# With the shallow EG-7000 cover, reusing the EG40 dead zone masked the
# near-side reflector before the far side lost the passenger. The range
# remains a model setting until it can be measured on the real machine.
replace('id="reflect-min" type="number" min="0" max="30" step="1" value="10"',
        'id="reflect-min" type="number" min="0" max="30" step="1" value="6"')
replace("""  const [a,b]=standardPair("exit",0);
  const c=newCabinet("main","tx",b.offset+cabinetWidth);
  const d=newCabinet("center","tx",c.offset+cabinetWidth+standardClearance);
  const e=newCabinet("secondary","rx",d.offset+cabinetWidth+standardClearance);
  const origin=(d.offset+e.offset)/2;
  return {cabinets:[a,b,c,d,e].map(cabinet=>({...cabinet,offset:cabinet.offset-origin})),settings:{}};""",
        """  const [a,b]=standardPair("dual",0);
  const origin=b.offset/2;
  return {cabinets:[a,b].map(cabinet=>({...cabinet,offset:cabinet.offset-origin})),settings:{}};""")
replace('const opaque=[], indicators=[], panels=[], movingFlaps=[];',
        'const opaque=[], indicators=[], panels=[], movingFlaps=[], svgSurfaces=[], resetButtonMeshes=[], passengerScreens=[], shinkansenSwitches=[];')
replace('      indicators.push({side, object, stop, center:',
        '      const resetMark=stop?makeResetSymbol(accessor):null;\n      indicators.push({side, object, stop, resetMark, center:')
replace('    const flap=model.extras.flaps[mesh.name];',
        '''    if(material.name==="passenger-screen"){
      const [side,,,position]=mesh.name.split(" ");
      passengerScreens.push({side:side.toLowerCase(),position,accessor,mesh:upload(data,color,material.name)});
      continue;
    }
    if(mesh.name.includes(" svg ")){
      const [side,,face]=mesh.name.split(" ");
      svgSurfaces.push({side:side.toLowerCase(),face,accessor,mesh:{...upload(data,color,material.name),tag:face}});
      continue;
    }
    if(mesh.name.includes(" abnormal ")){
      const [side,,position]=mesh.name.split(" ");
      shinkansenSwitches.push({side:side.toLowerCase(),position,accessor,part:material.name,
        mesh:upload(data,color,material.name)});
      continue;
    }
    if(mesh.name.endsWith(" reset button")){
      const [side,end]=mesh.name.split(" ");
      const worldEnd=(end==="in")===(side==="TX")?"entry":"exit";
      resetButtonMeshes.push({side:side.toLowerCase(),end:worldEnd,mesh:upload(data,color,material.name)});
      continue;
    }
    const flap=model.extras.flaps[mesh.name];''')
replace("varying vec3 surfaceNormal;\nvoid main()","varying vec3 surfaceNormal, modelPosition;\nvoid main()")
replace("  float c = partPose.x","  modelPosition = position;\n  float c = partPose.x")
replace("varying vec3 surfaceNormal;\nvoid main()",'''varying vec3 surfaceNormal, modelPosition;
uniform bool useArtwork;
uniform sampler2D artwork;
uniform vec4 artworkU, artworkV;
uniform int artworkIcMode;
void main()''')
replace("  gl_FragColor = vec4(color.rgb * (luminous || color.a < 0.99 ? 1.0 : intensity), color.a);",
        '''  vec4 tintColor=color;
  if(useArtwork){
    vec4 point=vec4(modelPosition,1.0);
    vec4 sampleColor=texture2D(artwork,vec2(dot(point,artworkU),dot(point,artworkV)));
    if(sampleColor.a>0.4){
      vec3 rgb=sampleColor.rgb;
      if(artworkIcMode>0){
        float marking=clamp((min(rgb.r,rgb.g)-.24)*2.2,0.0,1.0);
        if(artworkIcMode==1)rgb=mix(vec3(.078,.31,.63),rgb,marking);
        else if(artworkIcMode==2)rgb=mix(vec3(.87,.09,.16),vec3(1.0,.87,.86),marking);
        else rgb=mix(vec3(.08,.12,.17),vec3(.51,.58,.64),marking);
      }
      tintColor=vec4(rgb,1.0);
    }
  }
  gl_FragColor = vec4(tintColor.rgb * (luminous || tintColor.a < 0.99 ? 1.0 : intensity), tintColor.a);''')
replace("  drawIndicators(time,lane);","  drawSvgSurfaces(lane);\n  drawEg7000PassengerScreens(lane,time);\n  drawIndicators(time,lane);")
replace("  for(const face of detachedFaces)drawLane(face,time);",
        """  for(const face of detachedFaces)drawLane(face,time);
  drawResetButtons();
  drawShinkansenAbnormalSwitches(time,null,m);
  resetButtonView=m;""")
replace('      object.color=colors[state];\n      draw(object,offset,state!=="off");',
        '      object.color=colors[state];\n      drawSvgIc(object,offset,side,state);')
replace('    upload(new Float32Array(disk),[1,.12,.19,1],"stop"),',
        '    upload(new Float32Array(projectEndMark(disk,face,.0011)),[1,.12,.19,1],"stop"),')
replace('    upload(new Float32Array(bar),[1,.98,.96,1],"stop-bar"),',
        '    upload(new Float32Array(projectEndMark(bar,face,.0013)),[1,.98,.96,1],"stop-bar"),')
replace('    const normal=[end,0,0];\n    const skinPoint=',
        '    const backingStart=backing.length, inkStart=ink.length;\n    const normal=[end,0,0];\n    const skinPoint=')
replace('  }\n}\nfunction buildLaneStickers(){',
        '    projectEndMark(backing,end,.0011,backingStart);\n    projectEndMark(ink,end,.0013,inkStart);\n  }\n}\nfunction buildLaneStickers(){')
replace('object.color=isLit?defaultColor:[.16,.19,.20,1];',
        'object.color=isLit?defaultColor:[.82,.86,.90,1];')
replace('slope,.0065,.026);','slope,.0016,.013);')
replace('for(const offset of [-.010,.010])appendDeckPatch(tabs,[x,y+.0019,z+offset],slope,.004,.006);',
        'for(const offset of [-.005,.005])appendDeckPatch(tabs,[x,y+.0019,z+offset],slope,.0012,.003);')
replace('</style>', 'label:has(> #tx-window),label:has(> #rx-window){display:none}\n</style>')
replace("const fixedView={azimuth:.75,elevation:.77,distance:2.65,",
        "const fixedView={azimuth:.75,elevation:.60,distance:1.85,")
passenger_lcd=passenger_lcd_assets(ASSETS / "lcd")
replace("setupLayout();\nsetupLane();", (SRC/"models/shinkansen/surfaces.js").read_text().replace("__ART__",json.dumps(artwork))
        .replace("__PASSENGER_LCD__",json.dumps(passenger_lcd,separators=(",",":")))+
        "\n"+(SRC/"models/shinkansen/reset_buttons.js").read_text()+
        "\nsetupLayout();\nsetupLane();")
output = OUTPUT/f"{model_name}-3Dビューア.html"
output.write_text(source)
print(f"{output} ({output.stat().st_size:,} bytes)")
