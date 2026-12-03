// NK15068 map setup for the BMX Streets community "SDK V2" (Unity 2022.3.0f1, HDRP).
// Put this file in the SDK project at Assets/Editor/NK15068MapSetup.cs and the exported mesh
// (nk15068.obj + nk15068.mtl from scripts/export_mesh.py) in Assets/NK15068/.
// Then use the NK15068 menu: 1 sets up the scene, 2 builds the map and copies it to the game.
// See docs/bmx-streets/sdk-v2.md. Not yet run in Unity: check the Console after each step.
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

public static class NK15068MapSetup
{
    const string ModelPath = "Assets/NK15068/nk15068.obj";
    const string ScenePath = "Assets/SDK.unity";
    const string SpawnPrefabPath = "Assets/Prefabs/SpawnPoint.prefab";
    const string LightingPrefabPath = "Assets/Prefabs/Lighting and graphics.prefab";
    const string BundleName = "testmap";
    const string OutputDir = "Assets/StreamingAssets";

    // A point on 5th Avenue in the default export (OBJ coordinates: x east, y up, z south),
    // 15.6 m from the origin, which lies inside a building. Road direction in the same frame.
    static readonly Vector3 SpawnObj = new Vector3(-15.42f, -0.074f, 2.62f);
    static readonly Vector3 RoadDirObj = new Vector3(0.1676f, 0f, 0.9859f);

    [MenuItem("NK15068/1. Set up New Kensington map")]
    static void SetUp()
    {
        var importer = AssetImporter.GetAtPath(ModelPath) as ModelImporter;
        if (importer == null)
        {
            EditorUtility.DisplayDialog("NK15068", "Could not find " + ModelPath +
                ".\nCopy nk15068.obj and nk15068.mtl into Assets/NK15068 first.", "OK");
            return;
        }
        // Metres in, metres out; colliders on every mesh so the bike has something to ride on.
        importer.globalScale = 1f;
        importer.useFileScale = true;
        importer.addCollider = true;
        importer.importCameras = false;
        importer.importLights = false;
        importer.SaveAndReimport();

        if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
        var scene = EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);

        GameObject map = null;
        foreach (var root in scene.GetRootGameObjects())
        {
            if (root.name == "Map") map = root;
        }
        if (map == null) map = new GameObject("Map");

        // The shipped sample objects point at a model that is missing from the SDK; remove them
        // (and any earlier NK15068 setup) so the scene holds only our map.
        for (int i = map.transform.childCount - 1; i >= 0; i--)
        {
            Object.DestroyImmediate(map.transform.GetChild(i).gameObject);
        }
        foreach (var root in scene.GetRootGameObjects())
        {
            if (root.name == "SpawnPoint" || root.name == "Lighting and graphics") Object.DestroyImmediate(root);
        }

        var model = (GameObject)PrefabUtility.InstantiatePrefab(AssetDatabase.LoadAssetAtPath<GameObject>(ModelPath), scene);
        model.name = "nk15068";
        model.transform.SetParent(map.transform, false);
        int colliders = model.GetComponentsInChildren<MeshCollider>().Length;

        var lighting = (GameObject)PrefabUtility.InstantiatePrefab(
            AssetDatabase.LoadAssetAtPath<GameObject>(LightingPrefabPath), scene);
        lighting.name = "Lighting and graphics";

        var spawn = (GameObject)PrefabUtility.InstantiatePrefab(
            AssetDatabase.LoadAssetAtPath<GameObject>(SpawnPrefabPath), scene);
        spawn.name = "SpawnPoint";   // the game can only know it by this name

        // Unity's OBJ importer negates X, so OBJ (x, y, z) arrives at (-x, y, z).
        Vector3 target = model.transform.TransformPoint(new Vector3(-SpawnObj.x, SpawnObj.y, SpawnObj.z));
        Vector3 facing = model.transform.TransformDirection(new Vector3(-RoadDirObj.x, 0f, RoadDirObj.z));
        float half = spawn.transform.localScale.y / 2f;   // the SDK gizmo rests the box on the floor
        Vector3 position = target + Vector3.up * half;
        string where;
        Physics.SyncTransforms();
        RaycastHit hit;
        if (Physics.Raycast(target + Vector3.up * 5f, Vector3.down, out hit, 20f))
        {
            position = hit.point + Vector3.up * half;
            where = "on '" + hit.collider.name + "'";
            if (Mathf.Abs(hit.point.y - target.y) > 0.5f)
            {
                Debug.LogWarning("NK15068: the surface under the spawn is " + (hit.point.y - target.y).ToString("0.00") +
                    " m away from the expected road height. Check the spawn in the Scene view.");
            }
        }
        else
        {
            where = "from the export numbers (no collider found below)";
            Debug.LogWarning("NK15068: no collider under the spawn point. Is Generate Colliders on for the model?");
        }
        spawn.transform.SetPositionAndRotation(position, Quaternion.LookRotation(facing, Vector3.up));

        var sceneImporter = AssetImporter.GetAtPath(ScenePath);
        if (sceneImporter.assetBundleName != BundleName)
        {
            sceneImporter.assetBundleName = BundleName;
            sceneImporter.SaveAndReimport();
        }

        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        Selection.activeGameObject = spawn;
        if (SceneView.lastActiveSceneView != null) SceneView.lastActiveSceneView.FrameSelected();

        Debug.Log("NK15068: map set up. Mesh colliders: " + colliders + ". SpawnPoint at " +
            position.ToString("F2") + " " + where + ". Next: NK15068 > 2. Build map and copy to BMX Streets.");
    }

    [MenuItem("NK15068/2. Build map and copy to BMX Streets")]
    static void BuildAndCopy()
    {
        EditorSceneManager.SaveOpenScenes();
        var sceneImporter = AssetImporter.GetAtPath(ScenePath);
        if (sceneImporter == null || sceneImporter.assetBundleName != BundleName)
        {
            EditorUtility.DisplayDialog("NK15068", "Run NK15068 > 1. Set up New Kensington map first.", "OK");
            return;
        }
        Directory.CreateDirectory(OutputDir);
        // Same call as the SDK's own Assets > Build AssetBundles.
        var manifest = BuildPipeline.BuildAssetBundles(OutputDir, BuildAssetBundleOptions.None, BuildTarget.StandaloneWindows);
        string built = Path.Combine(OutputDir, BundleName);
        if (manifest == null || !File.Exists(built))
        {
            EditorUtility.DisplayDialog("NK15068", "The build failed. See the Console.", "OK");
            return;
        }
        long bytes = new FileInfo(built).Length;

        string maps = Path.Combine(System.Environment.GetFolderPath(System.Environment.SpecialFolder.MyDocuments),
            "BMX Streets", "Maps");
        if (!Directory.Exists(maps))
        {
            EditorUtility.DisplayDialog("NK15068", "Built " + built + " (" + bytes / 1048576 + " MB), but there is no " +
                maps + ".\nStart BMX Streets once, or copy the file into the game's Maps folder by hand.", "OK");
            EditorUtility.RevealInFinder(built);
            return;
        }
        string dest = Path.Combine(maps, BundleName);
        if (File.Exists(dest) && !EditorUtility.DisplayDialog("NK15068",
                dest + " already exists (another SDK map may use the same name). Replace it?", "Replace", "Cancel"))
        {
            return;
        }
        File.Copy(built, dest, true);
        Debug.Log("NK15068: copied " + bytes + " bytes to " + dest + ". In the game: pause, open the map list, pick it.");
        EditorUtility.RevealInFinder(dest);
    }
}
