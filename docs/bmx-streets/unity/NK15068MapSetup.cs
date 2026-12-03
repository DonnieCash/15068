// NK15068 map setup for BMX Streets (Unity 2022.3 HDRP).
// Works in the community "SDK V2" project and, if you have it, a project with the official MashBox SDK.
// Put this file at Assets/Editor/NK15068MapSetup.cs and the exported mesh (nk15068.obj + nk15068.mtl from
// scripts/export_mesh.py, optionally nk15068.png) in Assets/NK15068/. Then use the NK15068 menu.
// See docs/bmx-streets/sdk-v2.md. Not yet run in Unity: check the Console after each step.
using System;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using Object = UnityEngine.Object;

public static class NK15068MapSetup
{
    const string ModelPath = "Assets/NK15068/nk15068.obj";
    const string ThumbPath = "Assets/NK15068/nk15068.png";
    const string CommunityScenePath = "Assets/SDK.unity";
    const string SpawnPrefabPath = "Assets/Prefabs/SpawnPoint.prefab";
    const string LightingPrefabPath = "Assets/Prefabs/Lighting and graphics.prefab";
    const string MapName = "nk15068";
    const string OutputDir = "Assets/StreamingAssets";
    // Published maps (mod.io) carry this component on an object of this name.
    const string MashBoxSpawnType = "MashBoxSDK.Maps.MBSpawnLocation";
    const string MashBoxSpawnName = "[MashBox] Spawn Location";

    // A point on 5th Avenue in the default export (OBJ coordinates: x east, y up, z south). The export's own
    // origin lies inside a building, so the model is shifted to put this street point at the world origin:
    // a game that ignores our spawn marker and starts the rider at 0,0,0 still starts on the street.
    static readonly Vector3 SpawnObj = new Vector3(-15.42f, -0.074f, 2.62f);
    static readonly Vector3 RoadDirObj = new Vector3(0.1676f, 0f, 0.9859f);

    static Type FindType(string fullName)
    {
        foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
        {
            var t = asm.GetType(fullName);
            if (t != null) return t;
        }
        return null;
    }

    // One command, no clicks: Unity.exe -batchmode -quit -projectPath <SDK> -executeMethod NK15068MapSetup.BatchSetupAndBuild
    public static void BatchSetupAndBuild()
    {
        SetUp();
        BuildAndCopy();
    }

    [MenuItem("NK15068/1. Set up New Kensington map")]
    public static void SetUp()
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

        if (!Application.isBatchMode && !EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
        bool community = File.Exists(CommunityScenePath);
        var scene = community
            ? EditorSceneManager.OpenScene(CommunityScenePath, OpenSceneMode.Single)
            : EditorSceneManager.GetActiveScene();
        if (!community && string.IsNullOrEmpty(scene.path))
        {
            EditorUtility.DisplayDialog("NK15068", "Open (or save) the map scene you want to use first.", "OK");
            return;
        }

        GameObject map = null;
        foreach (var root in scene.GetRootGameObjects())
        {
            if (root.name == "Map") map = root;
        }
        if (map == null) map = new GameObject("Map");
        if (community)
        {
            // The community SDK's sample objects point at a model that is missing from the zip.
            for (int i = map.transform.childCount - 1; i >= 0; i--)
            {
                Object.DestroyImmediate(map.transform.GetChild(i).gameObject);
            }
        }
        else
        {
            var old = map.transform.Find("nk15068");
            if (old != null) Object.DestroyImmediate(old.gameObject);
        }
        foreach (var root in scene.GetRootGameObjects())
        {
            if (root.name == "SpawnPoint" || root.name == MashBoxSpawnName || (community && root.name == "Lighting and graphics"))
            {
                Object.DestroyImmediate(root);
            }
        }

        var model = (GameObject)PrefabUtility.InstantiatePrefab(AssetDatabase.LoadAssetAtPath<GameObject>(ModelPath), scene);
        model.name = "nk15068";
        model.transform.SetParent(map.transform, false);
        // Unity's OBJ importer negates X, so OBJ (x, y, z) arrives at (-x, y, z). Shift that street point to 0,0,0.
        model.transform.localPosition = -new Vector3(-SpawnObj.x, SpawnObj.y, SpawnObj.z);
        int colliders = model.GetComponentsInChildren<MeshCollider>().Length;
        Vector3 facing = model.transform.TransformDirection(new Vector3(-RoadDirObj.x, 0f, RoadDirObj.z));

        if (community)
        {
            var lightingAsset = AssetDatabase.LoadAssetAtPath<GameObject>(LightingPrefabPath);
            if (lightingAsset != null)
            {
                var lighting = (GameObject)PrefabUtility.InstantiatePrefab(lightingAsset, scene);
                lighting.name = "Lighting and graphics";
            }
        }

        Physics.SyncTransforms();
        Vector3 ground = Vector3.zero;
        string where = "at 0,0,0 (no collider found below; is Generate Colliders on?)";
        RaycastHit hit;
        if (Physics.Raycast(new Vector3(0f, 5f, 0f), Vector3.down, out hit, 20f))
        {
            ground = hit.point;
            where = "on '" + hit.collider.name + "'";
            if (Mathf.Abs(hit.point.y) > 0.5f)
            {
                Debug.LogWarning("NK15068: the surface at the spawn is " + hit.point.y.ToString("0.00") +
                    " m from the expected road height. Check the spawn in the Scene view.");
            }
        }
        else
        {
            Debug.LogWarning("NK15068: no collider under the spawn point. Is Generate Colliders on for the model?");
        }
        Quaternion rotation = Quaternion.LookRotation(facing, Vector3.up);

        GameObject selected = null;
        string spawnKind = "";
        var mbSpawn = FindType(MashBoxSpawnType);
        if (mbSpawn != null)
        {
            // The official component, as in published maps: one root object, scale 1, a little above the ground.
            var spawnGo = new GameObject(MashBoxSpawnName);
            SceneManagerMove(spawnGo, scene);
            spawnGo.AddComponent(mbSpawn);
            spawnGo.transform.SetPositionAndRotation(ground + Vector3.up * 0.1f, rotation);
            selected = spawnGo;
            spawnKind = MashBoxSpawnName + " (MashBox SDK)";
        }
        var spawnAsset = AssetDatabase.LoadAssetAtPath<GameObject>(SpawnPrefabPath);
        if (spawnAsset != null)
        {
            // The community SDK's marker; the game is only known to read the MashBox component above.
            var spawn = (GameObject)PrefabUtility.InstantiatePrefab(spawnAsset, scene);
            spawn.name = "SpawnPoint";
            float half = spawn.transform.localScale.y / 2f;
            spawn.transform.SetPositionAndRotation(ground + Vector3.up * half, rotation);
            if (selected == null) selected = spawn;
            spawnKind += (spawnKind.Length > 0 ? " and " : "") + "SpawnPoint (community SDK)";
        }
        if (selected == null) spawnKind = "none (no spawn component or prefab found); the street is at 0,0,0";

        if (community)
        {
            var sceneImporter = AssetImporter.GetAtPath(scene.path);
            if (sceneImporter.assetBundleName != MapName)
            {
                sceneImporter.assetBundleName = MapName;
                sceneImporter.SaveAndReimport();
            }
        }

        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        if (selected != null)
        {
            Selection.activeGameObject = selected;
            if (SceneView.lastActiveSceneView != null) SceneView.lastActiveSceneView.FrameSelected();
        }

        Debug.Log("NK15068: map set up. Mesh colliders: " + colliders + ". Spawn: " + spawnKind + ", " + where +
            ". Next: " + (mbSpawn != null
                ? "export with the MashBox SDK's own map exporter."
                : "NK15068 > 2. Build map and copy to BMX Streets."));
    }

    static void SceneManagerMove(GameObject go, UnityEngine.SceneManagement.Scene scene)
    {
        if (go.scene != scene) UnityEngine.SceneManagement.SceneManager.MoveGameObjectToScene(go, scene);
    }

    [MenuItem("NK15068/2. Build map and copy to BMX Streets")]
    public static void BuildAndCopy()
    {
        EditorSceneManager.SaveOpenScenes();
        var sceneImporter = AssetImporter.GetAtPath(CommunityScenePath);
        if (sceneImporter == null || sceneImporter.assetBundleName != MapName)
        {
            EditorUtility.DisplayDialog("NK15068", "This step is for the community SDK V2 project, after " +
                "NK15068 > 1. With the MashBox SDK, use its own map exporter instead.", "OK");
            return;
        }
        Directory.CreateDirectory(OutputDir);
        // Same call as the SDK's own Assets > Build AssetBundles.
        var manifest = BuildPipeline.BuildAssetBundles(OutputDir, BuildAssetBundleOptions.None, BuildTarget.StandaloneWindows);
        string built = Path.Combine(OutputDir, MapName);
        if (manifest == null || !File.Exists(built))
        {
            EditorUtility.DisplayDialog("NK15068", "The build failed. See the Console.", "OK");
            return;
        }
        long bytes = new FileInfo(built).Length;

        // Same layout as the published maps downloaded from mod.io: <name>.bundle, manifest.json,
        // version_log.json and a <name>.png thumbnail in one folder.
        string package = Path.Combine("Library", "NK15068Package", "NK15068");
        if (Directory.Exists(package)) Directory.Delete(package, true);
        Directory.CreateDirectory(package);
        File.Copy(built, Path.Combine(package, MapName + ".bundle"), true);
        File.WriteAllText(Path.Combine(package, "manifest.json"),
            "{\n  \"maps\": {\n    \"" + MapName + "\": { \"version\": 1, \"filename\": \"" + MapName +
            ".bundle\", \"size\": " + bytes + " }\n  }\n}\n");
        File.WriteAllText(Path.Combine(package, "version_log.json"),
            "{\n  \"versions\": {\n    \"" + MapName + "\": 1\n  }\n}\n");
        if (File.Exists(ThumbPath)) File.Copy(ThumbPath, Path.Combine(package, MapName + ".png"), true);

        string maps = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "BMX Streets", "Maps");
        if (!Directory.Exists(maps))
        {
            EditorUtility.DisplayDialog("NK15068", "Built the map (" + bytes / 1048576 + " MB) in " +
                Path.GetFullPath(package) + ", but there is no " + maps +
                ".\nStart BMX Streets once, or copy the NK15068 folder into the game's Maps folder by hand.", "OK");
            EditorUtility.RevealInFinder(Path.GetFullPath(package));
            return;
        }
        string dest = Path.Combine(maps, "NK15068");
        if (Directory.Exists(dest))
        {
            if (!Application.isBatchMode &&
                !EditorUtility.DisplayDialog("NK15068", dest + " already exists. Replace it?", "Replace", "Cancel")) return;
            Directory.Delete(dest, true);
        }
        Directory.CreateDirectory(dest);
        foreach (var f in Directory.GetFiles(package)) File.Copy(f, Path.Combine(dest, Path.GetFileName(f)), true);
        Debug.Log("NK15068: copied the map (" + bytes + " bytes) to " + dest +
            ". In the game: pause, open the map list, pick it. If it is missing, also try the bare file " + built +
            " copied into " + maps + ".");
        EditorUtility.RevealInFinder(dest);
    }
}
