package com.prosperssolutions.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.graphics.Point;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Lets Prospers organize a real folder on the phone (Camera, Pictures, Documents...).
 *
 * The user picks the folder once with Android's own folder picker. After that the app can list,
 * read, move and rename files inside it. Every path is relative to the picked folder.
 *
 * Safety rules:
 *  - Nothing is ever replaced: a move always lands on a free name ("Name (2).jpg").
 *  - Nothing is deleted. The only exception is the backup route below, where the old file is
 *    removed only after its moved copy has been checked, and empty folders Prospers made itself.
 *  - Hidden files and folders (starting with ".") and the "Android" system folder are never listed,
 *    so they are never moved.
 */
@CapacitorPlugin(name = "PhoneFolders")
public class PhoneFoldersPlugin extends Plugin {
    private static final int MAX_DEPTH = 40;
    private static final long MAX_READ_BYTES = 64L * 1024 * 1024;
    private static final String[] COLUMNS = {
        Document.COLUMN_DOCUMENT_ID,
        Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,
        Document.COLUMN_SIZE,
        Document.COLUMN_LAST_MODIFIED,
    };

    /** One file or folder we know about */
    private static final class Node {
        final String id;
        final String name;
        final boolean dir;
        final long size;
        final long modified;
        final String mime;

        Node(String id, String name, boolean dir, long size, long modified, String mime) {
            this.id = id;
            this.name = name;
            this.dir = dir;
            this.size = size;
            this.modified = modified;
            this.mime = mime;
        }

        Node renamed(String newId, String newName) {
            return new Node(newId, newName, dir, size, modified, mime);
        }
    }

    /** What we know about one picked folder. Phone storage ignores upper/lower case, so keys are lower-case. */
    private static final class Tree {
        final Uri uri;
        final Map<String, Node> byPath = new HashMap<>();
        final Set<String> listed = new HashSet<>();

        Tree(Uri uri) {
            this.uri = uri;
            byPath.put("", new Node(DocumentsContract.getTreeDocumentId(uri), "", true, 0, 0, Document.MIME_TYPE_DIR));
        }
    }

    /** All file work runs here, one job at a time, off the screen's thread */
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Map<String, Tree> trees = new HashMap<>();

    // ---------- Pick a folder ----------

    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        String startIn = call.getString("startIn", "");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && startIn != null && !startIn.isEmpty()) {
            intent.putExtra(
                DocumentsContract.EXTRA_INITIAL_URI,
                DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:" + startIn)
            );
        }
        startActivityForResult(call, intent, "folderPicked");
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        final Uri picked = data != null ? data.getData() : null;
        if (result.getResultCode() != Activity.RESULT_OK || picked == null) {
            JSObject out = new JSObject();
            out.put("cancelled", true);
            call.resolve(out);
            return;
        }
        try {
            // Keep access after the app is closed, so "Undo" still works next time
            resolver().takePersistableUriPermission(
                picked,
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            );
        } catch (SecurityException ignored) {
            // Still usable while the app stays open
        }
        worker.execute(() -> {
            try {
                Tree t = freshTree(picked.toString());
                Node root = t.byPath.get("");
                JSObject out = new JSObject();
                out.put("tree", picked.toString());
                out.put("name", queryString(docUri(t, root.id), Document.COLUMN_DISPLAY_NAME, "Your folder"));
                long flags = queryLong(docUri(t, root.id), Document.COLUMN_FLAGS, 0);
                out.put("canWrite", (flags & Document.FLAG_DIR_SUPPORTS_CREATE) != 0);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(plain(e));
            }
        });
    }

    // ---------- Read ----------

    /** Every visible file inside the folder (and the folders inside it). */
    @PluginMethod
    public void list(PluginCall call) {
        final String treeStr = call.getString("tree");
        final int max = call.getInt("max", 20000);
        worker.execute(() -> {
            try {
                Tree t = freshTree(treeStr);
                JSArray files = new JSArray();
                int[] counts = new int[2]; // [0] stopped at the limit, [1] folders too deep to open
                walk(t, "", 0, files, max, counts);
                JSObject out = new JSObject();
                out.put("files", files);
                out.put("hitLimit", counts[0] > 0);
                out.put("tooDeep", counts[1]);
                call.resolve(out);
            } catch (Exception e) {
                call.reject(plain(e));
            }
        });
    }

    private void walk(Tree t, String path, int depth, JSArray out, int max, int[] counts) throws IOException {
        if (depth > MAX_DEPTH) {
            counts[1]++;
            return;
        }
        for (Node n : children(t, path)) {
            if (n.name.startsWith(".")) continue; // hidden system files stay exactly where they are
            String child = join(path, n.name);
            if (n.dir) {
                if (n.name.equalsIgnoreCase("Android")) continue; // apps' own files: moving them breaks apps
                walk(t, child, depth + 1, out, max, counts);
                if (counts[0] > 0) return;
            } else {
                if (out.length() >= max) {
                    counts[0] = 1;
                    return;
                }
                JSObject f = new JSObject();
                f.put("path", child);
                f.put("name", n.name);
                f.put("size", n.size);
                f.put("modified", n.modified);
                f.put("mime", n.mime);
                out.put(f);
            }
        }
    }

    /** SHA-256 of a file, to find exact copies */
    @PluginMethod
    public void hash(PluginCall call) {
        final String treeStr = call.getString("tree");
        final String path = call.getString("path", "");
        worker.execute(() -> {
            try {
                Tree t = tree(treeStr);
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream in = open(t, path)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) digest.update(buf, 0, n);
                }
                StringBuilder hex = new StringBuilder();
                for (byte b : digest.digest()) hex.append(String.format(Locale.ROOT, "%02x", b));
                JSObject out = new JSObject();
                out.put("hash", hex.toString());
                call.resolve(out);
            } catch (Exception e) {
                call.reject(plain(e));
            }
        });
    }

    /** The date the camera saved inside a photo ("2024:03:12 14:32:05"), or nothing */
    @PluginMethod
    public void cameraDate(PluginCall call) {
        final String treeStr = call.getString("tree");
        final String path = call.getString("path", "");
        worker.execute(() -> {
            JSObject out = new JSObject();
            try (InputStream in = new BufferedInputStream(open(tree(treeStr), path))) {
                ExifInterface exif = new ExifInterface(in);
                String date = exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL);
                if (date == null) date = exif.getAttribute(ExifInterface.TAG_DATETIME_DIGITIZED);
                if (date == null) date = exif.getAttribute(ExifInterface.TAG_DATETIME);
                out.put("date", date);
            } catch (Exception | OutOfMemoryError e) {
                out.put("date", null); // not a photo this phone can read: the name or last-changed date is used
            }
            call.resolve(out);
        });
    }

    /** A small JPEG of a photo (longest side about `size`), as base64. Used for look-alikes and AI name ideas. */
    @PluginMethod
    public void thumbnail(PluginCall call) {
        final String treeStr = call.getString("tree");
        final String path = call.getString("path", "");
        final int size = Math.max(16, Math.min(1024, call.getInt("size", 256)));
        worker.execute(() -> {
            JSObject out = new JSObject();
            Bitmap bmp = null;
            try {
                Tree t = tree(treeStr);
                Uri uri = docUri(t, node(t, path).id);
                try {
                    bmp = DocumentsContract.getDocumentThumbnail(resolver(), uri, new Point(size, size), null);
                } catch (Exception ignored) {
                    bmp = null;
                }
                if (bmp == null) bmp = decodeSmall(uri, size);
                if (bmp != null) {
                    float scale = Math.min(1f, (float) size / Math.max(bmp.getWidth(), bmp.getHeight()));
                    if (scale < 1f) {
                        Bitmap smaller = Bitmap.createScaledBitmap(
                            bmp,
                            Math.max(1, Math.round(bmp.getWidth() * scale)),
                            Math.max(1, Math.round(bmp.getHeight() * scale)),
                            true
                        );
                        if (smaller != bmp) bmp.recycle();
                        bmp = smaller;
                    }
                    ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
                    bmp.compress(Bitmap.CompressFormat.JPEG, 75, jpeg);
                    out.put("data", Base64.encodeToString(jpeg.toByteArray(), Base64.NO_WRAP));
                } else {
                    out.put("data", null);
                }
            } catch (Exception | OutOfMemoryError e) {
                out.put("data", null);
            } finally {
                if (bmp != null) bmp.recycle();
            }
            call.resolve(out);
        });
    }

    /** The first `bytes` of a file as text (for plain-text previews and the undo list) */
    @PluginMethod
    public void readText(PluginCall call) {
        final String treeStr = call.getString("tree");
        final String path = call.getString("path", "");
        final int bytes = Math.max(1, Math.min(8 * 1024 * 1024, call.getInt("bytes", 4096)));
        worker.execute(() -> {
            try (InputStream in = open(tree(treeStr), path)) {
                byte[] data = readUpTo(in, bytes);
                JSObject out = new JSObject();
                out.put("text", new String(data, StandardCharsets.UTF_8));
                call.resolve(out);
            } catch (Exception e) {
                call.reject(plain(e));
            }
        });
    }

    /** A whole file as base64 (only for "save a copy instead") */
    @PluginMethod
    public void readFile(PluginCall call) {
        final String treeStr = call.getString("tree");
        final String path = call.getString("path", "");
        worker.execute(() -> {
            try {
                Tree t = tree(treeStr);
                Node n = node(t, path);
                if (n.size > MAX_READ_BYTES) throw new IOException(n.name + " is too big to copy here. Use Organize instead.");
                try (InputStream in = open(t, path)) {
                    byte[] data = readUpTo(in, (int) MAX_READ_BYTES);
                    JSObject out = new JSObject();
                    out.put("data", Base64.encodeToString(data, Base64.NO_WRAP));
                    call.resolve(out);
                }
            } catch (Exception | OutOfMemoryError e) {
                call.reject(e instanceof Exception ? plain((Exception) e) : "The phone ran out of memory copying that file.");
            }
        });
    }

    // ---------- Change ----------

    /** Write a small text file (the undo list). Creates its folder if needed. */
    @PluginMethod
    public void writeText(PluginCall call) {
        final String treeStr = call.getString("tree");
        final String path = call.getString("path", "");
        final String text = call.getString("text", "");
        worker.execute(() -> {
            try {
                Tree t = tree(treeStr);
                Uri target;
                if (has(t, path)) {
                    target = docUri(t, node(t, path).id);
                } else {
                    Node folder = mkdirs(t, parentOf(path), new ArrayList<>());
                    target = DocumentsContract.createDocument(resolver(), docUri(t, folder.id), "application/octet-stream", nameOf(path));
                    if (target == null) throw new IOException("Couldn't save the undo list.");
                    String id = DocumentsContract.getDocumentId(target);
                    t.byPath.put(key(path), new Node(id, nameOf(path), false, 0, 0, "application/octet-stream"));
                }
                try (OutputStream o = resolver().openOutputStream(target, "wt")) {
                    if (o == null) throw new IOException("Couldn't save the undo list.");
                    o.write(text.getBytes(StandardCharsets.UTF_8));
                }
                call.resolve();
            } catch (Exception e) {
                call.reject(plain(e));
            }
        });
    }

    /**
     * Move one file into a folder (made if needed) under a new name. Never replaces anything:
     * if the name is taken, "(2)", "(3)"... is added. Returns where it ended up, and any folders it made.
     */
    @PluginMethod
    public void move(PluginCall call) {
        final String treeStr = call.getString("tree");
        final String from = call.getString("from", "");
        final String toFolder = call.getString("toFolder", "");
        final String toName = call.getString("toName", "");
        worker.execute(() -> {
            try {
                Tree t = tree(treeStr);
                List<String> made = new ArrayList<>();
                String finalPath = moveOne(t, tidy(from), tidy(toFolder), toName == null ? "" : toName.trim(), made);
                JSObject out = new JSObject();
                out.put("path", finalPath);
                out.put("newFolders", new JSArray(made));
                call.resolve(out);
            } catch (Exception e) {
                call.reject(plain(e));
            }
        });
    }

    /** Remove folders Prospers made, but only if they are empty (deepest first). */
    @PluginMethod
    public void removeEmptyFolders(PluginCall call) {
        final String treeStr = call.getString("tree");
        final JSArray paths = call.getArray("paths", new JSArray());
        worker.execute(() -> {
            int removed = 0;
            try {
                Tree t = tree(treeStr);
                List<String> list = new ArrayList<>();
                for (int i = 0; i < paths.length(); i++) list.add(tidy(paths.getString(i)));
                Collections.sort(list, (a, b) -> b.split("/").length - a.split("/").length);
                for (String p : list) {
                    if (p.isEmpty() || !has(t, p)) continue;
                    Node n = node(t, p);
                    if (!n.dir || !children(t, p).isEmpty()) continue;
                    try {
                        if (DocumentsContract.deleteDocument(resolver(), docUri(t, n.id))) {
                            t.byPath.remove(key(p));
                            t.listed.remove(key(p));
                            removed++;
                        }
                    } catch (Exception ignored) {
                        // leave it: an empty folder does no harm
                    }
                }
            } catch (Exception ignored) {
                // best effort only
            }
            JSObject out = new JSObject();
            out.put("removed", removed);
            call.resolve(out);
        });
    }

    private String moveOne(Tree t, String from, String toFolder, String toName, List<String> made) throws IOException {
        Node src = node(t, from);
        if (src.dir) throw new IOException(nameOf(from) + " is a folder, not a file.");
        String fromFolder = parentOf(from);
        String wanted = toName.isEmpty() ? src.name : toName;
        boolean sameFolder = key(fromFolder).equals(key(toFolder));
        if (sameFolder && src.name.equals(wanted)) return from; // already right where it belongs

        Node srcParent = node(t, fromFolder);
        Node dst = mkdirs(t, toFolder, made);
        if (!t.listed.contains(key(toFolder))) children(t, toFolder);

        // A name that's free where the file is going (and where it is now, for the rename step)
        String name = freeName(t, toFolder, sameFolder ? null : fromFolder, wanted, src);
        Node cur = src;
        String curPath = from;
        if (!cur.name.equals(name)) {
            cur = rename(t, curPath, cur, name);
            curPath = join(fromFolder, cur.name);
            if (sameFolder) return curPath;
        }
        try {
            Node moved = moveDoc(t, cur, curPath, srcParent, dst, toFolder);
            return join(toFolder, moved.name);
        } catch (IOException e) {
            if (!cur.name.equals(src.name)) {
                try {
                    rename(t, curPath, cur, src.name); // put the old name back
                } catch (IOException ignored) {
                    // the file is still in its old folder, just with the new name
                }
            }
            throw e;
        }
    }

    private String freeName(Tree t, String folder, String alsoFolder, String wanted, Node self) throws IOException {
        int dot = wanted.lastIndexOf('.');
        String stem = dot > 0 ? wanted.substring(0, dot) : wanted;
        String ext = dot > 0 ? wanted.substring(dot) : "";
        String candidate = wanted;
        for (int n = 2; takenBySomeoneElse(t, folder, candidate, self)
            || (alsoFolder != null && takenBySomeoneElse(t, alsoFolder, candidate, self)); n++) {
            candidate = stem + " (" + n + ")" + ext;
            if (n > 9999) throw new IOException("Couldn't find a free name for " + wanted);
        }
        return candidate;
    }

    private boolean takenBySomeoneElse(Tree t, String folder, String name, Node self) throws IOException {
        if (!t.listed.contains(key(folder))) children(t, folder);
        Node n = t.byPath.get(key(join(folder, name)));
        return n != null && !n.id.equals(self.id);
    }

    private Node rename(Tree t, String path, Node n, String newName) throws IOException {
        Uri out = DocumentsContract.renameDocument(resolver(), docUri(t, n.id), newName);
        // Some phones hand back nothing when the file keeps its id: then the old id still works
        String id = out != null ? DocumentsContract.getDocumentId(out) : n.id;
        String actual = queryString(docUri(t, id), Document.COLUMN_DISPLAY_NAME, null);
        if (actual == null) throw new IOException("Couldn't rename " + n.name + ".");
        Node renamed = n.renamed(id, actual);
        t.byPath.remove(key(path));
        t.byPath.put(key(join(parentOf(path), actual)), renamed);
        return renamed;
    }

    private Node moveDoc(Tree t, Node cur, String curPath, Node srcParent, Node dst, String toFolder) throws IOException {
        Uri out = null;
        try {
            out = DocumentsContract.moveDocument(resolver(), docUri(t, cur.id), docUri(t, srcParent.id), docUri(t, dst.id));
        } catch (Exception e) {
            out = null;
        }
        Node moved;
        if (out != null) {
            String id = DocumentsContract.getDocumentId(out);
            moved = cur.renamed(id, queryString(docUri(t, id), Document.COLUMN_DISPLAY_NAME, cur.name));
        } else {
            // Look again before trying the backup route: the move may have worked after all
            String fromFolder = parentOf(curPath);
            children(t, fromFolder);
            children(t, toFolder);
            Node there = t.byPath.get(key(join(toFolder, cur.name)));
            if (!t.byPath.containsKey(key(curPath)) && there != null) {
                moved = there;
            } else {
                moved = copyThenRemove(t, cur, dst);
            }
        }
        t.byPath.remove(key(curPath));
        t.byPath.put(key(join(toFolder, moved.name)), moved);
        return moved;
    }

    /** Backup route for storage that can't move: copy, check the copy, then remove the old one. */
    private Node copyThenRemove(Tree t, Node cur, Node dst) throws IOException {
        // "octet-stream" keeps the name exactly as it is (other types can get an extension added)
        Uri made = DocumentsContract.createDocument(resolver(), docUri(t, dst.id), "application/octet-stream", cur.name);
        if (made == null) throw new IOException("Couldn't move " + cur.name + ".");
        try {
            try (InputStream in = resolver().openInputStream(docUri(t, cur.id));
                 OutputStream o = resolver().openOutputStream(made, "w")) {
                if (in == null || o == null) throw new IOException("Couldn't open " + cur.name + ".");
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
            }
            if (queryLong(made, Document.COLUMN_SIZE, -1) != cur.size) {
                throw new IOException("The moved copy of " + cur.name + " didn't check out, so it was left where it was.");
            }
            if (!DocumentsContract.deleteDocument(resolver(), docUri(t, cur.id))) {
                throw new IOException("Couldn't move " + cur.name + ".");
            }
        } catch (IOException | RuntimeException e) {
            try {
                DocumentsContract.deleteDocument(resolver(), made); // take the half-made copy away again
            } catch (Exception ignored) {
                // nothing more we can do; the original is untouched
            }
            throw e instanceof IOException ? (IOException) e : new IOException(e.getMessage());
        }
        String id = DocumentsContract.getDocumentId(made);
        return new Node(id, queryString(made, Document.COLUMN_DISPLAY_NAME, cur.name), false, cur.size, cur.modified, cur.mime);
    }

    /** Make a folder path (and any folders above it). Adds every folder it made to `made`. */
    private Node mkdirs(Tree t, String folder, List<String> made) throws IOException {
        if (folder.isEmpty()) return t.byPath.get("");
        if (has(t, folder)) {
            Node n = node(t, folder);
            if (n.dir) return n;
            throw new IOException("A file called \"" + nameOf(folder) + "\" is in the way of a new folder.");
        }
        Node parent = mkdirs(t, parentOf(folder), made);
        Uri uri = DocumentsContract.createDocument(resolver(), docUri(t, parent.id), Document.MIME_TYPE_DIR, nameOf(folder));
        if (uri == null) throw new IOException("Couldn't make the folder \"" + nameOf(folder) + "\".");
        Node n = new Node(DocumentsContract.getDocumentId(uri), nameOf(folder), true, 0, 0, Document.MIME_TYPE_DIR);
        t.byPath.put(key(folder), n);
        t.listed.add(key(folder)); // brand new, so we know it's empty
        made.add(folder);
        return n;
    }

    // ---------- Finding things ----------

    private Tree tree(String treeStr) throws IOException {
        if (treeStr == null || treeStr.isEmpty()) throw new IOException("Pick a folder first.");
        Tree t = trees.get(treeStr);
        if (t == null) {
            t = new Tree(Uri.parse(treeStr));
            trees.put(treeStr, t);
        }
        return t;
    }

    private Tree freshTree(String treeStr) throws IOException {
        if (treeStr == null || treeStr.isEmpty()) throw new IOException("Pick a folder first.");
        Tree t = new Tree(Uri.parse(treeStr));
        trees.put(treeStr, t);
        return t;
    }

    /** Read a folder's contents (and remember them) */
    private List<Node> children(Tree t, String path) throws IOException {
        Node parent = node(t, path);
        if (!parent.dir) throw new IOException(nameOf(path) + " is not a folder.");
        Uri uri = DocumentsContract.buildChildDocumentsUriUsingTree(t.uri, parent.id);
        List<Node> list = new ArrayList<>();
        try (Cursor c = resolver().query(uri, COLUMNS, null, null, null)) {
            if (c == null) throw new IOException("Couldn't open the folder " + label(path) + ".");
            while (c.moveToNext()) {
                String mime = c.isNull(2) ? "" : c.getString(2);
                list.add(new Node(
                    c.getString(0),
                    c.isNull(1) ? "" : c.getString(1),
                    Document.MIME_TYPE_DIR.equals(mime),
                    c.isNull(3) ? 0 : c.getLong(3),
                    c.isNull(4) ? 0 : c.getLong(4),
                    mime
                ));
            }
        }
        String prefix = key(path).isEmpty() ? "" : key(path) + "/";
        t.byPath.keySet().removeIf(k -> k.length() > prefix.length() && k.startsWith(prefix) && k.indexOf('/', prefix.length()) < 0);
        for (Node n : list) t.byPath.put(prefix + key(n.name), n);
        t.listed.add(key(path));
        return list;
    }

    private Node node(Tree t, String path) throws IOException {
        Node n = t.byPath.get(key(path));
        if (n != null) return n;
        String parent = parentOf(path);
        if (!t.listed.contains(key(parent))) {
            children(t, parent);
            n = t.byPath.get(key(path));
            if (n != null) return n;
        }
        throw new FileNotFoundException(label(path) + " is not there any more.");
    }

    private boolean has(Tree t, String path) {
        try {
            node(t, path);
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    private InputStream open(Tree t, String path) throws IOException {
        InputStream in = resolver().openInputStream(docUri(t, node(t, path).id));
        if (in == null) throw new IOException("Couldn't open " + label(path) + ".");
        return in;
    }

    /** Decode a photo at a small size (when the phone has no ready-made thumbnail), turned the right way up */
    private Bitmap decodeSmall(Uri uri, int size) throws IOException {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        try (InputStream in = resolver().openInputStream(uri)) {
            BitmapFactory.decodeStream(in, null, bounds);
        }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
        int sample = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= size) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        Bitmap bmp;
        try (InputStream in = resolver().openInputStream(uri)) {
            bmp = BitmapFactory.decodeStream(in, null, opts);
        }
        if (bmp == null) return null;
        int degrees = 0;
        try (InputStream in = resolver().openInputStream(uri)) {
            if (in != null) {
                int o = new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                degrees = o == ExifInterface.ORIENTATION_ROTATE_90 ? 90 : o == ExifInterface.ORIENTATION_ROTATE_180 ? 180 : o == ExifInterface.ORIENTATION_ROTATE_270 ? 270 : 0;
            }
        } catch (Exception ignored) {
            degrees = 0;
        }
        if (degrees == 0) return bmp;
        Matrix m = new Matrix();
        m.postRotate(degrees);
        Bitmap turned = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
        if (turned != bmp) bmp.recycle();
        return turned;
    }

    private String queryString(Uri uri, String column, String fallback) {
        try (Cursor c = resolver().query(uri, new String[] { column }, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getString(0);
        } catch (Exception ignored) {
            // fall through
        }
        return fallback;
    }

    private long queryLong(Uri uri, String column, long fallback) {
        try (Cursor c = resolver().query(uri, new String[] { column }, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getLong(0);
        } catch (Exception ignored) {
            // fall through
        }
        return fallback;
    }

    private static byte[] readUpTo(InputStream in, int limit) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[64 * 1024];
        int total = 0;
        int n;
        while (total < limit && (n = in.read(buf, 0, Math.min(buf.length, limit - total))) > 0) {
            out.write(buf, 0, n);
            total += n;
        }
        return out.toByteArray();
    }

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }

    private static Uri docUri(Tree t, String id) {
        return DocumentsContract.buildDocumentUriUsingTree(t.uri, id);
    }

    private static String key(String path) {
        return path.toLowerCase(Locale.ROOT);
    }

    private static String tidy(String path) {
        if (path == null) return "";
        String p = path.replace('\\', '/');
        while (p.startsWith("/")) p = p.substring(1);
        while (p.endsWith("/")) p = p.substring(0, p.length() - 1);
        return p.replaceAll("/+", "/");
    }

    private static String parentOf(String path) {
        int i = path.lastIndexOf('/');
        return i < 0 ? "" : path.substring(0, i);
    }

    private static String nameOf(String path) {
        int i = path.lastIndexOf('/');
        return i < 0 ? path : path.substring(i + 1);
    }

    private static String join(String folder, String name) {
        return folder.isEmpty() ? name : folder + "/" + name;
    }

    private static String label(String path) {
        return path.isEmpty() ? "your folder" : "\"" + nameOf(path) + "\"";
    }

    private static String plain(Exception e) {
        if (e instanceof SecurityException) {
            return "Prospers no longer has permission for that folder. Pick it again.";
        }
        String msg = e.getMessage();
        return msg == null || msg.isEmpty() ? "Something went wrong with that folder. Nothing was changed." : msg;
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
        super.handleOnDestroy();
    }
}
