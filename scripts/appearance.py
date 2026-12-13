"""Project the revision drawing onto the EG40 cabinet and its fitted parts."""
import base64
from copy import deepcopy
import json
import math
from pathlib import Path
import re
import subprocess
from xml.etree import ElementTree as ET

import numpy as np

NS = "http://www.w3.org/2000/svg"
ET.register_namespace("", NS)

def tag(name):
    return f"{{{NS}}}{name}"

# The drawing normalizes the longitudinal span to 1000 units.
SOURCE_WIDTH = 109.375
CABINET_CM, METAL_CM, PLINTH_CM = 175, 98, 7
RAIL_WIDTH = 23
COVER_PAINT = {"#35454d":"#1d2225", "#283e45":"#171b1e", "#222e33":"#14191b",
               "#435159":"#1d2225"}

class Appearance:
    def __init__(self, path):
        self.root = ET.parse(path).getroot()
        shell = self.part("main-sensor-side-silhouette").get("d")
        self.upper_radius,self.lower_radius = map(float,re.findall(r"A([\d.]+)",shell)[:2])
        self.bottom_corner = float(re.search(r"V([\d.]+) A90",shell)[1])
        self.floor_edge = self.bottom_corner+self.lower_radius
        # The drawing includes overlap under the skirt. Register the metal edge
        # to the actual plinth, and crop the same view box for every texture.
        self.floor = self.floor_edge * (METAL_CM + PLINTH_CM) / METAL_CM
        self.source_deck = self.cover_outline(self.part("main-upper-cover-shoulder").get("d"))
        self.sources={"deck":self.source_deck,"aux":np.array([
            (x,self.shoulder(x,76,103)) for x in np.linspace(0,1000,181)
        ])}
        self.mount=self.part("eg40-abnormal-display-switch")
        surface=self.part("main-top-operating-surface")
        self.display_light=next(node for node in surface if node.get("fill")=="#68b5eb")
        self.plan_offset=self.translation(surface)[1]
        self.front_y_offset=self.translation(self.part("main-inlet-end-controls"))[0]
        self.inlet=self.part("main-top-inlet")[1]
        self.inlet_slot=self.part("main-top-inlet")[5]
        self.inlet_depth=.019
        self.pocket=self.part("main-left-flap-recess")

    def part(self,key):
        node=self.root.find(f".//*[@id='{key}']")
        if node is None: raise ValueError(f"Missing drawing part {key}")
        return node

    @staticmethod
    def translation(node):
        return tuple(map(float,re.findall(r"[-+]?\d+(?:\.\d+)?",node.get("transform",""))[:2]))

    @staticmethod
    def shoulder(x,radius,start):
        horizontal=max(0,radius-min(x,1000-x))
        return start+radius-math.sqrt(max(0,radius**2-horizontal**2))

    @staticmethod
    def cover_outline(path):
        tokens=iter(re.findall(r"[MCA]|[-+]?\d+(?:\.\d+)?",path))
        points=[]
        for command in tokens:
            if command=="M":
                points.append(np.array([float(next(tokens)),float(next(tokens))]))
            elif command=="C":
                a=points[-1]
                b,c,d=[np.array([float(next(tokens)),float(next(tokens))]) for _ in range(3)]
                for t in np.linspace(0,1,10)[1:]:
                    points.append((1-t)**3*a+3*(1-t)**2*t*b+3*(1-t)*t*t*c+t**3*d)
            elif command=="A":
                rx,ry,rotation,large,sweep,x,y=[float(next(tokens)) for _ in range(7)]
                if (rotation,large,sweep)!=(0,0,1):
                    raise ValueError("Unsupported end arc in the EG40 cover")
                # Ends at the vertical tangent of the right elliptical shoulder.
                begin=math.asin((points[-1][0]-(x-rx))/rx)
                for a in np.linspace(begin,math.pi/2,24)[1:]:
                    points.append(np.array([x-rx+rx*math.sin(a),y-ry*math.cos(a)]))
            else:
                raise ValueError(f"Unsupported cover command {command}")
        return np.array(points)

    def deck_y(self,x,auxiliary=False):
        source=self.sources["aux" if auxiliary else "deck"]
        return float(np.interp(x,source[:,0],source[:,1]))

    def shell_bottom(self,x):
        dx=max(0,self.lower_radius-min(x,1000-x))
        return self.bottom_corner+math.sqrt(max(0,self.lower_radius**2-dx**2))

    def sensor_centers(self):
        marks=self.part("eg40-optical-sensor-marks")
        centers={}
        for node in marks:
            key=node.get("id","")
            if key.startswith(("eg40-window-through-","eg40-reflective-")):
                prefix="R" if "reflective" in key else "T"
                centers[prefix+key.rsplit("-",1)[1]]=tuple(float(node.get("data-c"+axis)) for axis in ("x","y"))
        screws=[n for n in self.part("main-hardware") if n.tag==tag("circle") and n.get("r")=="2.6"]
        for i,node in enumerate(sorted(screws,key=lambda n:float(n.get("cx")),reverse=True),1):
            centers[f"T-L{i}"]=tuple(float(node.get("c"+axis)) for axis in ("x","y"))
        for number,kind in enumerate(("lower-sensor-1","lower-sensor-2","upper-sensor-1","upper-sensor-2"),1):
            node=self.part("main-left-flap-"+kind)
            x,y=tuple(float(node.get("c"+axis)) for axis in ("x","y"))
            centers[f"F{number}L"]=(x,y)
            centers[f"F{number}R"]=(1000-x,y)
        return centers

    def rear_reflective_centers(self):
        rear = self.part("center-rear-passage")
        modules = next((group for group in rear if group.get("aria-label") == "反射型センサ"), ())
        return {f"R{number}":self.translation(module) for number,module in enumerate(modules,1)}

    def inlet_sections(self):
        x,y,w,h,r=(float(self.inlet.get(key)) for key in ("x","y","width","height","rx"))
        y+=self.plan_offset
        samples=np.linspace(x,x+w,44)
        limits=[]
        for t in samples:
            delta=max(0,r-min(t-x,x+w-t))
            edge=r-math.sqrt(max(0,r*r-delta*delta))
            limits.append((float(t),y+edge,y+h-edge))
        return limits

    def end_x(self,y,is_inlet,profile="rim"):
        # The end elevation follows the projected rounding along the length.
        if y>self.bottom_corner:
            dx=self.lower_radius-math.sqrt(max(0,self.lower_radius**2-(y-self.bottom_corner)**2))
            return 1000-dx if is_inlet else dx
        if profile=="rim":
            r=self.upper_radius
            edge=r-math.sqrt(max(0,r**2-(min(r,y)-r)**2))
            return 1000-edge if is_inlet else edge
        return 1000 if is_inlet else 0

    @staticmethod
    def remove(root,predicate):
        for parent in root.iter():
            for node in list(parent):
                if predicate(node):
                    parent.remove(node)

    def texture(self, part, view, size, remove=()):
        root=ET.Element(tag("svg"),width=str(size[0]),height=str(size[1]),
                        viewBox=" ".join(map(str,view)),preserveAspectRatio="none")
        root.append(deepcopy(self.root.find(tag("defs"))))
        node=deepcopy(self.part(part))
        node.attrib.pop("transform",None)
        self.remove(node,lambda child:any(child.get("id","").endswith(key) for key in remove))
        if part.endswith(("side-elevation","rear-passage")):
            if part.endswith("rear-passage"):
                self.remove(node,lambda child:child.get("aria-label")=="反射型センサ")
            self.remove(node,lambda child:child.tag==tag("circle") and child.get("r")=="2.6" and child.get("cy")=="235")
            for child in node.iter():
                if child.get("id","").endswith(("-upper-cover-fill","-sensor-side-silhouette")):
                    child.set("fill",COVER_PAINT.get(child.get("fill"),child.get("fill")))
            # The casing is continuous where a one-way lane omits a flap.
            for edge in (False,True):
                outline=deepcopy(self.part("main-left-flap-recess"))
                outline.attrib.pop("id",None)
                outline.set("fill","#dce4e5")
                outline.set("stroke","#536970")
                outline.set("stroke-width","1")
                if edge:outline.set("transform","translate(1000 0) scale(-1 1)")
                node.append(outline)
        if part.endswith("elevation"):
            self.remove(node,lambda child:child.tag==tag("text") and float(child.get("y","0"))>SOURCE_WIDTH)
        if part in ("main-top-elevation","slave-top-elevation"):
            inlet=next(child for child in node.iter() if child.get("id")==part.replace("top-elevation","top-inlet"))
            del inlet[1:]
        if part.endswith("inlet-end"):
            for controls in node.findall(".//"+tag("g")):
                children=list(controls)
                field=next((i for i,child in enumerate(children)
                            if child.get("id","").endswith("passage-led-square-field")),None)
                if field is not None:
                    for child in children[field-1:field+2]:
                        controls.remove(child)
        if part.endswith(("top-elevation","inlet-end","outlet-end")):
            for child in node.iter():
                fill=child.get("fill")
                if fill in COVER_PAINT:
                    child.set("fill",COVER_PAINT[fill])
                if child.get("fill") in ("#1d2225","#bfcbd0") and child.tag in (tag("path"),tag("rect")):
                    child.set("stroke","none")
        if part.endswith(("inlet-end","outlet-end")):
            plan=self.part(part.rsplit("-",2)[0]+"-top-elevation")
            highlight=next(child for child in plan if child.tag==tag("line"))
            line_x=float(highlight.get("y1"))
            if part.endswith("inlet-end"):
                line_x=SOURCE_WIDTH-line_x
            ET.SubElement(node,tag("line"),x1=str(line_x),x2=str(line_x),y1="0",y2=str(self.floor_edge),
                          stroke=highlight.get("stroke"),**{"stroke-width":highlight.get("stroke-width")})
        root.append(node)
        pixels=subprocess.run(["rsvg-convert","--format=png"],input=ET.tostring(root),
                              capture_output=True,check=True).stdout
        return "data:image/png;base64,"+base64.b64encode(pixels).decode()

    def artwork(self):
        art={}
        variants = (("main",""),("aux","aux-"),("ic-main","ic-"),("ic-aux","ic-aux-"),
                    ("slave","slave-"),("ic-slave","ic-slave-"),
                    ("wide-main","wide-"),("wide-slave","wide-slave-"),
                    ("wide-ic-main","wide-ic-"),("wide-ic-slave","wide-ic-slave-"))
        for role,key in variants:
            if self.root.find(f".//*[@id='{role}']") is None:
                continue
            art[key+"aisle"]=self.texture(role+"-side-elevation",(0,0,1000,self.floor),(2048,1024),
                                          ("-top-lamp-side","-flaps","-sensor-window-indicators"))
            art[key+"rear"]=self.texture(role+"-rear-metal",(0,0,1000,self.floor),(2048,1024),("-top-lamp-side",))
            art[key+"top"]=self.texture(role+"-top-elevation",(0,0,1000,SOURCE_WIDTH),(2048,256),("-top-lamp-plan",))
            for end in ("inlet","outlet"):
                art[key+end]=self.texture(role+f"-{end}-end",(0,0,SOURCE_WIDTH,self.floor),(256,1024),
                                           ("-nameplate","-reset-switch","ic-main-reset-switch"))
        for prefix in ("","ic-"):
            art[prefix+"center-rear"]=self.texture(prefix+"center-rear-passage",(0,0,1000,self.floor),(2048,1024),
                                                   ("-top-lamp-side","-flaps","-sensor-window-indicators"))
        return art

    def nameplates(self,scale_y):
        result={}
        for role in ("main","center","aux"):
            result[role]={}
            for end in ("inlet","outlet"):
                group=self.part(f"{role}-{end}-end-nameplate")
                numbers=lambda value:list(map(float,re.findall(r"[-+]?\d+(?:\.\d+)?",value)))
                dx,dy,sx,sy=numbers(group.get("transform","")) or (0,0,1,1)
                plates=[]
                for node in group.findall(tag("path")):
                    x,y,sign,_=numbers(node.get("transform"))
                    width=abs(numbers(node.get("d"))[0])
                    u=dx+sx*x
                    z=(SOURCE_WIDTH/2-u if end=="inlet" else u-SOURCE_WIDTH/2)/1000
                    plates.append(dict(z=z,y=(self.floor-dy-sy*(y+14))*scale_y,
                                       halfWidth=width*sx/1000,height=28*sy*scale_y,
                                       front=sign==(1 if end=="inlet" else -1)))
                result[role][end]=plates
        return result

    def casing(self,quad,triangle,box,scale_y,width,gap,covered_end,wide_footprints,outside_housings,housing_spans):
        y=lambda v:(self.floor-v)*scale_y
        x=lambda v:v/1000-.5
        skin=lambda v,w,z:(x(v),y(w),z)
        rail=width*RAIL_WIDTH/SOURCE_WIDTH
        near=-gap/2
        far=near-width
        split=far+rail
        z=lambda drawing_z:far+drawing_z/SOURCE_WIDTH*width
        inlet_sections=self.inlet_sections()
        hole_a,hole_b=inlet_sections[0][0],inlet_sections[-1][0]
        hole_x,hole_low,hole_high=np.array(inlet_sections).T
        pocket_width=float(self.pocket.get("width"))
        pocket_y=float(self.pocket.get("y"))
        pocket_end=pocket_y+float(self.pocket.get("height"))
        # The ticket label is specified in the end elevation. Wrap its
        # upper portion around the shoulder, below the inlet's yellow rim.
        inlet_label_y=159
        nose=self.source_deck[self.source_deck[:,0]>940]
        label_x=float(np.interp(inlet_label_y,nose[:,1],nose[:,0]))
        samples=sorted(set(np.linspace(0,1000,201))|set(self.source_deck[:,0])|
                       set(hole_x)|{pocket_width,1000-pocket_width,label_x})
        plinth=self.part("main-plinth")
        base_x,base_w=(float(plinth.get(attr)) for attr in ("x","width"))
        wide_bounds=[(min(x for x,_ in shape),max(x for x,_ in shape)) for shape in wide_footprints]
        for side,sign in (("TX",1),("RX",-1)):
            def put(mesh,mat,points):
                points=[(sign*p[0],p[1],sign*p[2]) for p in points]
                quad(side+" "+mesh,mat,*points)
            def end_strip(label,mode,z0,z1,profile,auxiliary=False):
                is_inlet=label=="inlet"
                end=1000 if is_inlet else 0
                top=self.upper_radius if profile=="rim" else self.deck_y(end,auxiliary)
                cuts={value for value in covered_end or () if top<value<self.floor_edge}
                ys=sorted(set(np.linspace(top,self.floor_edge,71)) | {self.bottom_corner} | cuts)
                for a,b in zip(ys,ys[1:]):
                    u,v=(self.end_x(t,is_inlet,profile) for t in (a,b))
                    covered=covered_end is not None and covered_end[0]<=a and b<=covered_end[1]
                    put(f"art {label} {mode}"+(" under-wide-cap" if covered else ""),"dark",
                        [skin(u,a,z0),skin(u,a,z1),skin(v,b,z1),skin(v,b,z0)])
            for a,b in zip(samples,samples[1:]):
                ra,rb=(self.shoulder(t,self.upper_radius,0) for t in (a,b))
                fa,fb=(self.shell_bottom(t) for t in (a,b))
                cutouts=[shape for shape,(lo,hi) in zip(wide_footprints,wide_bounds) if a<hi and b>lo]
                for mode,auxiliary in (("reader",False),("auxiliary",True)):
                    da,db=(self.deck_y(t,auxiliary) for t in (a,b))
                    def top_band(lo0,hi0,lo1,hi1):
                        projection="inlet" if not auxiliary and a>=label_x else "top"
                        def emit(surface,lo,hi):
                            if hi-lo<1e-9:
                                return
                            def edge(t):
                                u,v=a+(b-a)*t,da+(db-da)*t
                                return skin(u,v,lo0+(lo1-lo0)*t),skin(u,v,hi0+(hi1-hi0)*t)
                            low_a,high_a=edge(lo)
                            low_b,high_b=edge(hi)
                            put(f"art {surface} {mode}","dark",[low_a,high_a,high_b,low_b])
                        cursor=0
                        for begin,end in housing_spans((a,da),(b,db),cutouts):
                            emit(projection,cursor,begin)
                            emit("standard-"+projection,begin,end)
                            cursor=end
                        emit(projection,cursor,1)
                    if not auxiliary and hole_a<=a and b<=hole_b:
                        low_a,low_b=(z(np.interp(t,hole_x,hole_low)) for t in (a,b))
                        high_a,high_b=(z(np.interp(t,hole_x,hole_high)) for t in (a,b))
                        top_band(split,low_a,split,low_b)
                        top_band(high_a,near,high_b,near)
                        put(f"art {'inlet' if a>=label_x else 'top'} ic-fill","dark",
                            [skin(a,da,low_a),skin(a,da,high_a),skin(b,db,high_b),skin(b,db,low_b)])
                    else:
                        top_band(split,near,split,near)
                    end= -1 if b<=pocket_width else 1 if a>=1000-pocket_width else 0
                    if cutouts:
                        panel=[(a,da),(b,db),(b,fb),(a,fa)]
                        for part in outside_housings(panel,cutouts):
                            points=[(sign*x(v),y(w),sign*near) for v,w in part]
                            for i in range(1,len(points)-1):
                                triangle(f"{side} art wide-aisle {mode}","steel",points[0],points[i],points[i+1])
                    def aisle_band(upper_a,upper_b,lower_a,lower_b,name=""):
                        surface="standard-aisle" if cutouts else "aisle"
                        put(f"art {surface} {mode}{name}","steel",
                            [skin(a,upper_a,near),skin(b,upper_b,near),skin(b,lower_b,near),skin(a,lower_a,near)])
                    if end:
                        pair="tx-end" if sign*end>0 else "rx-end"
                        aisle_band(da,db,pocket_y,pocket_y)
                        aisle_band(pocket_end,pocket_end,fa,fb)
                        aisle_band(pocket_y,pocket_y,pocket_end,pocket_end," "+pair)
                    else:
                        aisle_band(da,db,fa,fb)
                    put(f"art window {mode}","window",[skin(a,ra,split),skin(b,rb,split),skin(b,db,split),skin(a,da,split)])
                put("art top fitted","trim",[skin(a,ra,far),skin(a,ra,split),skin(b,rb,split),skin(b,rb,far)])
                put("art rear fitted","steel",[skin(a,ra,far),skin(b,rb,far),skin(b,fb,far),skin(a,fa,far)])
                at_pocket=b<=pocket_width or a>=1000-pocket_width
                def center_band(top_a,top_b,bottom_a,bottom_b,part=""):
                    put("art rear center"+part,"steel",[skin(a,top_a,far),skin(b,top_b,far),
                        skin(b,bottom_b,far),skin(a,bottom_a,far)])
                if at_pocket:
                    center_band(ra,rb,pocket_y,pocket_y)
                    center_band(pocket_end,pocket_end,fa,fb)
                else:
                    center_band(ra,rb,fa,fb)
            a,b=self.lower_radius,1000-self.lower_radius
            put("shell underside","steel",[skin(a,self.floor_edge,near),skin(b,self.floor_edge,near),
                skin(b,self.floor_edge,far),skin(a,self.floor_edge,far)])
            for label in ("inlet","outlet"):
                end_strip(label,"reader",split,near,"deck")
                end_strip(label,"auxiliary",split,near,"deck",True)
                end_strip(label,"fitted",far,split,"rim")
            for end in (-1,1):
                a,b=(0,pocket_width) if end<0 else (1000-pocket_width,1000)
                recess=near-.024
                pair="tx-end" if sign*end>0 else "rx-end"
                mesh=f"pocket {pair}"
                def lining(points,material="flap-return"):
                    put(mesh,material,[skin(*point) for point in points])
                lining([(a,pocket_y,recess),(b,pocket_y,recess),(b,pocket_end,recess),(a,pocket_end,recess)],"flap-pocket")
                lining([(a,pocket_end,near),(b,pocket_end,near),(b,pocket_end,recess),(a,pocket_end,recess)])
                for edge in (max(.35,a),min(999.65,b)):
                    lining([(edge,pocket_y,near),(edge,pocket_end,near),(edge,pocket_end,recess),(edge,pocket_y,recess)])
                if end<0:
                    # Recess the switch into the ceiling and seal the socket behind it.
                    pin=float(self.mount.get("data-side-x"))
                    lo,hi=near-.020,near-.006
                    roof=[(a,pin-8,recess,near),(pin+8,b,recess,near),
                          (pin-8,pin+8,recess,lo),(pin-8,pin+8,hi,near)]
                    lining([(pin-8,pocket_y-2,lo),(pin+8,pocket_y-2,lo),
                            (pin+8,pocket_y-2,hi),(pin-8,pocket_y-2,hi)])
                    for edge in (pin-8,pin+8):
                        lining([(edge,pocket_y,lo),(edge,pocket_y,hi),
                                (edge,pocket_y-2,hi),(edge,pocket_y-2,lo)])
                    for edge in (lo,hi):
                        lining([(pin-8,pocket_y,edge),(pin+8,pocket_y,edge),
                                (pin+8,pocket_y-2,edge),(pin-8,pocket_y-2,edge)])
                else:
                    roof=[(a,b,recess,near)]
                for left,right,lo,hi in roof:
                    lining([(left,pocket_y,lo),(right,pocket_y,lo),(right,pocket_y,hi),(left,pocket_y,hi)])
            a,b=sorted((sign*x(base_x),sign*x(base_x+base_w)))
            z0,z1=sorted((sign*far,sign*near))
            box(side+" base","plinth",(a,0,z0),(b,y(self.floor_edge),z1))
        # Seam follows both the roof and the visible end returns of the rim.
        ys=sorted(set(np.linspace(self.upper_radius,self.floor_edge,71)) | {self.bottom_corner})
        rim=[skin(a,self.shoulder(a,self.upper_radius,0),0) for a in samples]
        ends=[[skin(self.end_x(t,inlet),t,0) for t in ys] for inlet in (False,True)]
        for path in [rim,*ends]:
            for (a,ya,_),(b,yb,_) in zip(path,path[1:]):
                # Bias along the local surface normal to stay above the
                # adjacent trim without extending across the end face.
                nx,ny=yb-ya,a-b
                if path is rim: nx,ny=-nx,-ny
                if path is ends[1]: nx,ny=-nx,-ny
                scale=.0005/math.hypot(nx,ny)
                a,b=a+nx*scale,b+nx*scale
                ya,yb=ya+ny*scale,yb+ny*scale
                quad("cabinet joint","cabinet-joint",(a,ya,-.0008),(b,yb,-.0008),
                     (b,yb,.0008),(a,ya,.0008))

    def fittings(self,quad,triangle,scale_y,width,gap,wide_nose,led_panel,paint):
        front=-gap/2
        back=front-width
        slot_z=lambda v:back+v/SOURCE_WIDTH*width
        inset=lambda v:(self.floor-v)*scale_y

        def plate(side,name,material,points):
            sign=1 if side=="TX" else -1
            quad(side+" "+name,material,*[(sign*(x/1000-.5),y,sign*z) for x,y,z in points])
        def at_deck(x):
            return inset(self.deck_y(x))
        def bounds(node,dx=0,dy=0):
            x=float(node.get("x"))+dx
            y=float(node.get("y"))+dy
            return x,y,x+float(node.get("width")),y+float(node.get("height"))
        ic=next(node for node in self.part("main-top-ic") if node.get("fill")=="#285abc")
        ix,iy,jx,jy=bounds(ic,dy=self.plan_offset)
        radius=float(ic.get("rx"))
        for side in ("TX","RX"):
            sign=1 if side=="TX" else -1
            def nose(v,y,lift,inlet=True):
                return (sign*(self.end_x(y,inlet)/1000-.5+(lift if inlet else -lift)),inset(y),sign*slot_z(SOURCE_WIDTH-v))
            for role,variant in (("main","standard"),("ic-main","standard-ic"),
                                 ("wide-main","wide"),("wide-ic-main","wide-ic")):
                is_wide=variant.startswith("wide")
                if is_wide and wide_nose is None:
                    continue
                controls=self.root.find(f".//*[@id='{role}-inlet-end-controls']")
                if controls is None:
                    continue
                dx,dy=self.translation(controls)
                field=self.part(role+"-passage-led-square-field")
                frame=list(controls)[list(controls).index(field)-1]
                matrix=self.part(role+"-passage-led-matrix")
                fills=[dot.get("fill") for dot in matrix]
                unlit=max(dict.fromkeys(fills),key=fills.count)
                u0,v0,u1,v1=bounds(field)
                uc,vc=(u0+u1)/2,(v0+v1)/2
                span=min(u1-u0,v1-v0)/2
                dots=[]
                states={}
                for dot in matrix:
                    u,v,r=map(lambda k:float(dot.get(k)),("cx","cy","r"))
                    dots.append((u,v,r))
                    addressed=states[u,v]=[]
                    if dot.get("fill")!=unlit:
                        addressed.append(("arrow",paint(dot)))
                    if math.hypot(u-uc,v-vc)<=span*.97:
                        bar=abs(v-vc)<span*.24 and abs(u-uc)<span*.70
                        addressed.append(("stop","route-white" if bar else "route-red"))
                dim=next(dot for dot in matrix if dot.get("fill")==unlit)
                def panel_point(u,v,lift):
                    u,v=u+dx,v+dy
                    if is_wide:
                        return (sign*(wide_nose(v)+lift),inset(v),sign*slot_z(SOURCE_WIDTH-u))
                    return nose(u,v,lift)
                led_panel(triangle,quad,side+" led-panel "+variant,panel_point,frame,field,dots,states,
                          (paint(frame),paint(field),paint(dim)))

            for x0,x1 in zip(np.linspace(ix,jx,38)[:-1],np.linspace(ix,jx,38)[1:]):
                def ic_limits(x):
                    delta=max(0,radius-min(x-ix,jx-x))
                    edge=radius-math.sqrt(max(0,radius*radius-delta*delta))
                    return slot_z(iy+edge),slot_z(jy-edge)
                lo0,hi0=ic_limits(x0)
                lo1,hi1=ic_limits(x1)
                a,b=at_deck(x0)+.0009,at_deck(x1)+.0009
                plate(side,"IC surface","ic",[(x0,a,lo0),(x0,a,hi0),(x1,b,hi1),(x1,b,lo1)])
            a,lo,b,hi=bounds(self.display_light,dy=self.plan_offset)
            plate(side,"display warning","display-warning",[(a,at_deck(a)+.001,slot_z(lo)),
                (a,at_deck(a)+.001,slot_z(hi)),(b,at_deck(b)+.001,slot_z(hi)),(b,at_deck(b)+.001,slot_z(lo))])

            a,lo,b,hi=bounds(self.part("main-top-display-active-area"),dy=self.plan_offset)
            for x0,x1 in zip(np.linspace(a,b,12)[:-1],np.linspace(a,b,12)[1:]):
                y0,y1=at_deck(x0)+.0015,at_deck(x1)+.0015
                plate(side,"credit display","display-screen",[(x0,y0,slot_z(lo)),(x0,y0,slot_z(hi)),
                    (x1,y1,slot_z(hi)),(x1,y1,slot_z(lo))])

            for end in ("inlet","outlet"):
                inlet=end=="inlet"
                cap=self.root.find(f".//*[@id='main-{end}-reset-switch']")
                if cap is None:
                    continue
                x0,y0,x1,y1=bounds(cap)
                for name,material,lift,margin in (
                    (f"reset {end} collar deck controls","switch-rim",.0010,0),
                    (f"button reset rest {end}","reset-cap",.0023,1.4),
                    (f"button reset down {end}","reset-down",.0015,1.4),
                ):
                    points=[nose(v,y,lift,inlet) for v,y in ((x0+margin,y0+margin),(x1-margin,y0+margin),
                            (x1-margin,y1-margin),(x0+margin,y1-margin))]
                    quad(side+" "+name,material,*points)

            # The cutout's ceiling is part of the housing. The cap fits into
            # its own opening, entirely behind the aisle-side lip.
            pin=float(self.mount.get("data-side-x"))
            mount_y=inset(float(self.pocket.get("y")))
            socket_lo,socket_hi=front-.020,front-.006
            for variant,lift,material in (("rest",.0006,"switch-cap"),("down",-.0010,"switch-down")):
                y=mount_y-lift
                plate(side,"button abnormal "+variant,material,[(pin-8,y,socket_lo),(pin+8,y,socket_lo),
                    (pin+8,y,socket_hi),(pin-8,y,socket_hi)])
            outer=self.inlet_sections()
            rim=[(xs,ys) for xs,ys,_ in outer]+[(xs,ys) for xs,_,ys in reversed(outer)]
            slot=self.inlet_slot
            sx,sy,ex,ey=bounds(slot,dy=self.plan_offset)
            center_x,center_y=(sx+ex)/2,(sy+ey)/2
            def throat(x,y):
                return center_x+(x-center_x)*.44,center_y+(y-center_y)*.72
            def surface(x,y,depth=0):
                return (x,at_deck(x)-depth,slot_z(y))
            for i,a in enumerate(rim):
                b=rim[(i+1)%len(rim)]
                low_a,low_b=throat(*a),throat(*b)
                plate(side,"recess inlet deck controls","inlet-wall",
                      [surface(*a),surface(*b),surface(*low_b,self.inlet_depth),surface(*low_a,self.inlet_depth)])
                plate(side,"recess floor deck controls","inlet-floor",
                      [surface(center_x,center_y,self.inlet_depth),surface(*low_a,self.inlet_depth),
                       surface(*low_b,self.inlet_depth),surface(center_x,center_y,self.inlet_depth)])
            plate(side,"inlet opening deck controls","inlet-slot",[
                  surface(x,y,self.inlet_depth-.00045) for x,y in ((sx,sy),(sx,ey),(ex,ey),(ex,sy))])

    def viewer(self, template, script):
        def replace(old,new):
            nonlocal template
            if old not in template: raise ValueError(f"Missing EG40 appearance integration: {old}")
            template=template.replace(old,new,1)
        replace("varying vec3 surfaceNormal;\nvoid main()","varying vec3 surfaceNormal, artworkPosition;\nvoid main()")
        replace("  float c = partPose.x","  artworkPosition=position;\n  float c = partPose.x")
        replace("varying vec3 surfaceNormal;\nvoid main()", """varying vec3 surfaceNormal, artworkPosition;
uniform sampler2D eg40Artwork;
uniform vec4 eg40ArtU, eg40ArtV;
uniform int eg40ArtMode;
void main()""")
        replace("  gl_FragColor = vec4(color.rgb * (luminous || color.a < 0.99 ? 1.0 : intensity), color.a);","""
  vec3 paint=color.rgb;
  if(eg40ArtMode>0){
    vec4 point=vec4(artworkPosition,1.0);
    vec4 decal=texture2D(eg40Artwork,vec2(dot(point,eg40ArtU),dot(point,eg40ArtV)));
    if(decal.a>.4)paint=decal.rgb;
    if(eg40ArtMode>=2){
      float mark=clamp((min(paint.r,paint.g)-.26)*3.0,0.0,1.0);
      if(eg40ArtMode==3)paint=mix(vec3(.83,.073,.145),vec3(1,.92,.89),mark);
      if(eg40ArtMode==4)paint=mix(vec3(.065,.085,.10),vec3(.54,.62,.68),mark);
    }
  }
  gl_FragColor=vec4(paint*(luminous || color.a < .99 ? 1.0 : intensity),color.a);""")
        replace("let cabinetJointTemplate;", """const eg40Surfaces=[], eg40Buttons=[], eg40CreditScreens=[];
let cabinetJointTemplate;""")
        replace('    const flap=model.extras.flaps[mesh.name];',"""    if(mesh.name.includes(" art ")){
      const [side,,projection,variant,pair]=mesh.name.split(" ");
      eg40Surfaces.push({side:side.toLowerCase(),projection,variant,pair,mesh:upload(data,color,material.name)});
      continue;
    }
    if(mesh.name.includes(" button ")){
      const [side,,type,position,end]=mesh.name.split(" ");
      eg40Buttons.push({side:side.toLowerCase(),type,position,end,mesh:upload(data,color,material.name),accessor});
      continue;
    }
    if(material.name==="display-screen"){
      eg40CreditScreens.push({side:mesh.name.slice(0,2).toLowerCase(),
        mesh:upload(data,color,material.name),accessor});
      continue;
    }
    const flap=model.extras.flaps[mesh.name];""")
        replace('      draw(object,offset,state!=="off");','      drawEg40Ic(object,offset,side,state,face.cabinet.icOnly);')
        replace('appendDeckPatch(base,[x,y+.0015,z],slope,.0065,.026);',
                'appendDeckPatch(base,[x,y-.0013,z],slope,.0055,.016);')
        replace('for(const offset of [-.010,.010])appendDeckPatch(tabs,[x,y+.0019,z+offset],slope,.004,.006);',
                'for(const offset of [-.008,.008])appendDeckPatch(tabs,[x,y-.0009,z+offset],slope,.0037,.0035);')
        replace('    const normal=[end,0,0];\n    const skinPoint=',
                '    const startBacking=backing.length,startInk=ink.length;\n    const normal=[end,0,0];\n    const skinPoint=')
        replace('  }\n}\nfunction buildLaneStickers(){',
                '    seatEg40Sticker(backing,startBacking,end,.0007);\n    seatEg40Sticker(ink,startInk,end,.0010);\n  }\n}\nfunction buildLaneStickers(){')
        replace('  drawCabinetMeshes();','  drawEg40Cabinets();\n  drawCabinetMeshes();\n  drawEg40Buttons(time,null,m);\n  drawEg40CreditScreens(time);')
        replace('setupLayout();\nsetupLane();',script.read_text().replace("__EG40_ART__",json.dumps(self.artwork()))+
                '\nsetupLayout();\nsetupLane();')
        return template
