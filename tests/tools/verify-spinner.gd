# Godot 4, independent runtime import of the two AGC browser exports.
# Use an empty local project with an empty project.godot file.
# godot --headless --path /abs/project --script "$PWD/tests/tools/verify-spinner.gd" -- /abs/trimmed.glb /abs/connected.glb
# Pass a 2 mm right-edge trim first, then the full spinner. No source table.
extends SceneTree

var failed := false

func check(ok: bool, message: String) -> void:
    if not ok:
        failed = true
        printerr(message)

# Work in millimetres. Test the actual faces Godot imported, including
# any occluding faces crossing a through-hole, regardless of their normals.
func filled(faces: PackedVector3Array, point: Vector2) -> bool:
    for i in range(0, faces.size(), 3):
        var a := Vector2(faces[i].x, faces[i].z)
        var u := Vector2(faces[i+1].x, faces[i+1].z) - a
        var v := Vector2(faces[i+2].x, faces[i+2].z) - a
        var det := u.cross(v)
        if absf(det) < 0.000001:
            continue
        var x := (point - a).cross(v) / det
        var y := u.cross(point - a) / det
        if x >= -0.00001 and y >= -0.00001 and x + y <= 1.00001:
            return true
    return false

func inspect(path: String, right_edge: float) -> void:
    var gltf := GLTFDocument.new()
    var state := GLTFState.new()
    if gltf.append_from_file(path, state) != OK:
        check(false, 'GLB import failed')
        return
    var root := gltf.generate_scene(state)
    if not root:
        check(false, 'Scene creation failed')
        return
    var meshes := root.find_children('*', 'MeshInstance3D', true, false)
    if root is MeshInstance3D:
        meshes.append(root)
    if meshes.size() != 1:
        check(false, 'Expected one object')
        root.free()
        return
    var node := meshes[0] as MeshInstance3D
    var matrix := node.transform
    var parent := node.get_parent()
    while parent is Node3D:
        matrix = parent.transform * matrix
        parent = parent.get_parent()
    check(matrix.is_equal_approx(Transform3D.IDENTITY), 'Expected an identity object transform')
    var faces := node.mesh.get_faces()
    if faces.is_empty():
        check(false, 'Missing geometry')
        root.free()
        return
    var bounds := AABB(faces[0]*1000.0, Vector3.ZERO)
    var bearing := Vector2.ZERO
    var ring := {}
    for i in faces.size():
        var v := (matrix * faces[i])*1000.0
        faces[i] = v
        bounds = bounds.expand(v)
        var p := Vector2(v.x, v.z)
        if absf(v.y - 5) < 0.1 and p.length() < 5:
            var id := Vector2i((100*p).round())
            if not ring.has(id):
                bearing += p
                ring[id] = true
    # An open-bottom object has no flat underside that could hide
    # tabletop triangles inside otherwise correct bounds.
    var table_faces := 0
    for i in range(0, faces.size(), 3):
        if maxf(faces[i].y, maxf(faces[i+1].y, faces[i+2].y)) < bounds.end.y - 9.9:
            table_faces += 1
    check(table_faces == 0, 'Table surface left in selection')
    check(bounds.position.distance_to(Vector3(-30.2132,-5,-43.0454)) < 0.2, 'Unexpected negative bounds')
    check(bounds.end.distance_to(Vector3(right_edge,5,43.0454)) < 0.2, 'Unexpected positive bounds')
    bearing /= maxi(ring.size(), 1)
    check(ring.size() >= 30 and bearing.length() < 0.1, 'Bearing off the pivot')
    for n in 4:
        var center := Vector2.ZERO if n == 0 else Vector2.RIGHT.rotated((n-1)*TAU/3)*31
        var radius := 4 if n == 0 else 7
        check(not filled(faces, center), 'Blocked hole %d' % n)
        for sample in 16:
            var dir := Vector2.RIGHT.rotated(sample*TAU/16)
            check(not filled(faces, center+dir*(radius-0.25)), 'Narrowed hole %d' % n)
            check(filled(faces, center+dir*(radius+0.25)), 'Broken rim %d' % n)

    var gold := 0
    var blue := 0
    var private_pixels := 0
    for surface in node.mesh.get_surface_count():
        var attrs := node.mesh.surface_get_arrays(surface)
        check(attrs[Mesh.ARRAY_TEX_UV] != null and attrs[Mesh.ARRAY_TEX_UV].size() == attrs[Mesh.ARRAY_VERTEX].size(), 'Missing texture coordinates')
        var mat := node.get_active_material(surface) as BaseMaterial3D
        if not mat or not mat.albedo_texture:
            check(false, 'Missing object texture')
            continue
        var image := mat.albedo_texture.get_image()
        if not image or image.is_empty():
            check(false, 'Texture unavailable')
            continue
        for y in image.get_height():
            for x in image.get_width():
                var c := image.get_pixel(x,y)
                if c.r > 0.75 and c.g < 0.25 and c.b > 0.7:
                    private_pixels += 1
                if c.r > 0.8 and c.g > 0.5 and c.b < 0.3:
                    gold += 1
                if c.r < 0.2 and c.b > 0.7:
                    blue += 1
    check(private_pixels == 0 and gold > 20 and blue > 100, 'Unexpected atlas content')
    print(JSON.stringify({'file':path.get_file(),'triangles':faces.size()/3,'size_mm':str(bounds.size),
        'table_faces':table_faces,'openings_checked':4,
        'bearing_mm':str(bearing),'gold':gold,'blue':blue,'table_pixels':private_pixels}))
    root.free()

func _initialize() -> void:
    # On Godot 4.5.1, GLTFDocument can crash if no project was loaded.
    if not FileAccess.file_exists("res://project.godot"):
        printerr("Use --path to select an empty local project containing project.godot")
        quit(2)
        return
    var args := OS.get_cmdline_user_args()
    if args.size() != 2:
        printerr('Expected the trimmed and full GLB exports, in that order')
        quit(2)
        return
    inspect(args[0],46)
    inspect(args[1],48)
    quit(1 if failed else 0)
