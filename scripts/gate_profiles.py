"""Project the flap and housing contours from the gate reference elevations."""
import math
import re


def outline(element):
    tokens = iter(re.findall(r"[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)", element.attrib["d"]))
    points = []
    point = (0, 0)

    def number():
        return float(next(tokens))

    def pair():
        return number(), number()

    for cmd in tokens:
        if cmd in ("M", "L"):
            point = pair()
        elif cmd == "H":
            point = (number(), point[1])
        elif cmd == "V":
            point = (point[0], number())
        elif cmd == "C":
            start, first, second, end = point, pair(), pair(), pair()
            for i in range(1, 8):
                t = i / 8
                u = 1 - t
                points.append(tuple(u**3*a + 3*u*u*t*b + 3*u*t*t*c + t**3*d
                                    for a,b,c,d in zip(start, first, second, end)))
            point = end
        elif cmd == "A":
            # The listed contours use unrotated circular fillets.
            radius, ry = pair()
            rotation, large, sweep = number(), number(), number()
            end = pair()
            if radius != ry or rotation or large:
                raise ValueError("Expected a short circular fillet")
            dx, dy = end[0]-point[0], end[1]-point[1]
            chord = math.hypot(dx, dy)
            offset = math.sqrt(max(0, radius**2-(chord/2)**2)) * (1 if sweep else -1)
            cx = (point[0]+end[0])/2-dy/chord*offset
            cy = (point[1]+end[1])/2+dx/chord*offset
            start = math.atan2(point[1]-cy, point[0]-cx)
            delta = math.atan2(end[1]-cy, end[0]-cx)-start
            delta = delta % math.tau if sweep else -(-delta % math.tau)
            for i in range(1, 6):
                angle = start+delta*i/6
                points.append((cx+radius*math.cos(angle),cy+radius*math.sin(angle)))
            point = end
        elif cmd == "Z":
            point = points[0]
        else:
            raise ValueError(f"Unsupported flap outline command: {cmd}")
        if not points or point != points[-1]:
            points.append(point)
    return points[:-1] if points[-1] == points[0] else points


def extrude(triangle, quad, name, material, polygon, back, front):
    """Build a closed prism from a side-elevation contour and its depth."""
    mid = tuple(sum(row[i] for row in polygon)/len(polygon) for i in range(2))
    for a, b in zip(polygon, polygon[1:]+polygon[:1]):
        triangle(name, material, (*mid, front), (*a, front), (*b, front))
        triangle(name, material, (*mid, back), (*b, back), (*a, back))
        quad(name, material, (*a, back), (*b, back), (*b, front), (*a, front))


def molded_leaf(triangle, quad, name, material, polygon, back, front):
    """Mold the rounded face edges within the drawing's maximum silhouette."""
    center = tuple(sum(p[i] for p in polygon)/len(polygon) for i in range(2))
    thickness = front-back
    sections = [(back,.94),(back+thickness*.23,1),(front-thickness*.23,1),(front,.94)]
    rings = [[(center[0]+(x-center[0])*scale,center[1]+(y-center[1])*scale,z)
              for x,y in polygon] for z,scale in sections]
    for i in range(len(polygon)):
        j = (i+1)%len(polygon)
        for lower,upper in zip(rings,rings[1:]):
            quad(name,material,lower[i],lower[j],upper[j],upper[i])
        triangle(name,material,(*center,back),rings[0][j],rings[0][i])
        triangle(name,material,(*center,front),rings[-1][i],rings[-1][j])


def paint_for(palette, element):
    color = element.get("fill")
    key = "svg-"+color[1:]
    palette.setdefault(key, tuple(int(color[i:i+2], 16)/255 for i in (1,3,5))+(1,))
    return key


def horizontal_bounds(polygon, y):
    intersections = []
    for (x0,y0),(x1,y1) in zip(polygon,polygon[1:]+polygon[:1]):
        if y0 == y1 == y:
            intersections.extend((x0,x1))
        elif y0 != y1 and min(y0,y1) <= y <= max(y0,y1):
            intersections.append(x0+(x1-x0)*(y-y0)/(y1-y0))
    return (min(intersections),max(intersections)) if intersections else None


def housing_edges(housing):
    edges = list(zip(housing,housing[1:]+housing[:1]))
    winding = math.copysign(1,sum(a[0]*b[1]-a[1]*b[0] for a,b in edges))
    for a,b in edges:
        dx,dy = winding*(b[0]-a[0]),winding*(b[1]-a[1])
        yield lambda point,a=a,dx=dx,dy=dy: dx*(point[1]-a[1])-dy*(point[0]-a[0])


def housing_spans(start, end, housings):
    """Cut a sloping deck strip where it passes through a housing."""
    spans = []
    for housing in housings:
        low,high = 0,1
        for distance in housing_edges(housing):
            a,b = distance(start),distance(end)
            if a<0 and b<0:
                break
            if a<0:
                low=max(low,a/(a-b))
            elif b<0:
                high=min(high,a/(a-b))
            if low>=high:
                break
        else:
            spans.append((low,high))
    return sorted(spans)


def outside_housings(panel, housings):
    """Subtract convex side-elevation housings from an aisle skin panel."""
    parts = [panel]
    for housing in housings:
        edges = list(housing_edges(housing))
        outside = []
        for polygon in parts:
            if any(all(distance(p)<0 for p in polygon) for distance in edges):
                outside.append(polygon)
                continue
            for distance in edges:
                inside,cut = [],[]
                for p,q in zip(polygon,polygon[1:]+polygon[:1]):
                    dp,dq = distance(p),distance(q)
                    (inside if dp>=0 else cut).append(p)
                    if (dp>=0)!=(dq>=0):
                        point = tuple(u+(v-u)*dp/(dp-dq) for u,v in zip(p,q))
                        inside.append(point)
                        cut.append(point)
                if len(cut)>=3:
                    outside.append(cut)
                polygon=inside
                if len(polygon)<3:
                    break
        parts=outside
    return parts


def housing_face(triangle, quad, name, material, outline, opening, z, end_only=None):
    """Skin of the housing with the flap opening cut through it."""
    levels = sorted({point[1] for point in (*outline,*opening)})
    bottom = min((y for _,y in opening),default=math.inf)
    top = max((y for _,y in opening),default=-math.inf)
    for low, high in zip(levels,levels[1:]):
        outer_a, outer_b = horizontal_bounds(outline,low),horizontal_bounds(outline,high)
        if outer_a is None or outer_b is None:
            continue
        epsilon = min(1e-9,(high-low)*.001)
        inner_a = horizontal_bounds(opening,low+epsilon) if bottom <= low and high <= top else None
        inner_b = horizontal_bounds(opening,high-epsilon) if inner_a is not None else None
        if inner_a is None or inner_b is None:
            bands = [(outer_a,outer_b)]
        else:
            bands = [((outer_a[0],inner_a[0]),(outer_b[0],inner_b[0])),
                     ((inner_a[1],outer_a[1]),(inner_b[1],outer_b[1]))]
        for a,b in bands:
            panel = [(a[0],low),(a[1],low),(b[1],high),(b[0],high)]
            if end_only is None:
                quad(name,material,*((*p,z) for p in panel))
                continue
            region=clip_beyond_end(panel,end_only)
            for point in range(1,len(region)-1):
                triangle(name,material,(*region[0],z),(*region[point],z),(*region[point+1],z))


def pocket_lining(triangle, quad, name, opening, mouth, back, wall_paint, back_paint, bevel=.91, open_edge=None):
    """An open compartment with sloped returns and a separate rear wall."""
    cx = sum(x for x,_ in opening)/len(opening)
    cy = sum(y for _,y in opening)/len(opening)
    rear = [(cx+(x-cx)*bevel,cy+(y-cy)*bevel) for x,y in opening]
    for i, a in enumerate(opening):
        j = (i+1)%len(opening)
        if open_edge is None or not open_edge(a,opening[j]):
            quad(name,wall_paint,(*a,mouth),(*opening[j],mouth),(*rear[j],back),(*rear[i],back))
        if open_edge is None:
            triangle(name,back_paint,(cx,cy,back),(*rear[i],back),(*rear[j],back))
    if open_edge is not None:
        housing_face(triangle,quad,name,back_paint,rear,(),back)


def clip_beyond_end(polygon, end):
    """Keep the overhang outside a signed cabinet end coordinate."""
    sign = math.copysign(1,end)
    trimmed = []
    for a,b in zip(polygon,polygon[1:]+polygon[:1]):
        inside_a = (a[0]-end)*sign >= 0
        inside_b = (b[0]-end)*sign >= 0
        if inside_a:
            trimmed.append(a)
        if inside_a != inside_b:
            fraction = (end-a[0])/(b[0]-a[0])
            trimmed.append((end,a[1]+fraction*(b[1]-a[1])))
    return trimmed


def split_edge_on_y(a, b, heights):
    cuts = [] if a[1]==b[1] else sorted((h-a[1])/(b[1]-a[1]) for h in heights if min(a[1],b[1])<h<max(a[1],b[1]))
    points = [a]+[(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t) for t in cuts]+[b]
    return zip(points,points[1:])


def wrap_pocket(outside, opening, edge, lo, hi):
    """Continue the recess around the end of the cabinet."""
    levels = sorted({y for _,y in opening}|{lo,hi}|{y for _,y in outside if lo<y<hi})
    sides = [[],[]]
    for a,b in zip(levels,levels[1:]):
        exposed = lo<=a and b<=hi
        for height in (a,b):
            ends = list(horizontal_bounds(opening,height))
            if exposed:
                ends[edge]=horizontal_bounds(outside,height)[edge]
            for index,x in enumerate(ends):
                point = (x,height)
                if not sides[index] or sides[index][-1]!=point:
                    sides[index].append(point)
    return sides[0]+sides[1][::-1]


def housing_skin(triangle, quad, name, outside, opening, front, rear, floor, shell, lining, backing, end_skin,
                 bevel=.97, end_rim_only=False, slot=None, rear_paint=None):
    """Outer shroud, cut front rim and the recessed flap compartment."""
    end_name,end = end_skin
    edge_index = 1 if end>0 else 0

    def nose_edge(a,b):
        if a[1]==b[1]:
            return False
        edge=horizontal_bounds(outside,(a[1]+b[1])/2)[edge_index]
        return math.isclose((a[0]+b[0])/2,edge,abs_tol=1e-8)

    if slot:
        low,high,slot_back = slot
        low,high = max(low,min(y for _,y in opening)),min(high,max(y for _,y in opening))
        opening = wrap_pocket(outside,opening,edge_index,low,high)
        def open_edge(a,b):
            return low-1e-9<=min(a[1],b[1]) and max(a[1],b[1])<=high+1e-9 and nose_edge(a,b)
    else:
        open_edge=None
    housing_face(triangle,quad,name,shell,outside,opening,front,end if end_rim_only else None)
    for p,q in zip(outside,outside[1:]+outside[:1]):
        for a,b in split_edge_on_y(p,q,(low,high) if slot else ()):
            if end_rim_only and (a[0]+b[0]-2*end)*end<0:
                continue
            part=end_name if nose_edge(a,b) else name
            start=slot_back if slot and open_edge(a,b) else front
            quad(part,shell,(*a,start),(*b,start),(*b,rear),(*a,rear))
    # The cabinet forms the rear wall within its own length.
    sheet = clip_beyond_end(outside,end)
    if sheet:
        center = tuple(sum(point[i] for point in sheet)/len(sheet) for i in range(2))
        for a,b in zip(sheet,sheet[1:]+sheet[:1]):
            triangle(name,rear_paint or shell,(*center,rear),(*b,rear),(*a,rear))
    pocket_lining(triangle,quad,name,opening,front,floor,lining,backing,bevel,open_edge)


def led_panel(triangle, quad, name, point, frame, field, dots, states, materials, surface_rows=()):
    """Model the frame, circuit board, LED lenses, and luminous lens caps."""
    def surface(rect, base, lift, rim, material):
        x,y,w,h = [float(rect.get(key)) for key in ("x","y","width","height")]
        rows = sorted({y+h*i/12 for i in range(13)}|{level for level in surface_rows if y<level<y+h})
        for low,high in zip(rows,rows[1:]):
            quad(name+" "+rim,material,point(x,low,lift),point(x+w,low,lift),
                 point(x+w,high,lift),point(x,high,lift))
            for edge in (x,x+w):
                quad(name+" "+rim,material,point(edge,low,base),point(edge,high,base),
                     point(edge,high,lift),point(edge,low,lift))
        for level in (y,y+h):
            quad(name+" "+rim,material,point(x,level,base),point(x+w,level,base),
                 point(x+w,level,lift),point(x,level,lift))

    frame_paint,board_paint,lens_paint = materials
    surface(frame,0,.0011,"frame",frame_paint)
    surface(field,.0011,.0015,"board",board_paint)

    rings = [(math.cos(i*math.tau/8),math.sin(i*math.tau/8)) for i in range(8)]
    for u,v,r in dots:
        outer = [point(u+r*x,v+r*y,.00210) for x,y in rings]
        aperture = [point(u+.68*r*x,v+.68*r*y,.00172) for x,y in rings]
        edges = zip(range(8),(1,2,3,4,5,6,7,0))
        for i,j in edges:
            quad(name+" lenses",lens_paint,outer[i],outer[j],aperture[j],aperture[i])
        lit = states.get((u,v),())
        if not lit:
            continue
        # Let the lit lens face fill the dot and sit forward of its rim.
        # A recessed cap is mostly hidden when seen from above the cabinet.
        luminous = [point(u+.92*r*x,v+.92*r*y,.0030) for x,y in rings]
        center = point(u,v,.00325)
        for state,material in lit:
            for i,j in zip(range(8),(1,2,3,4,5,6,7,0)):
                triangle(name+" "+state,material,center,luminous[i],luminous[j])
