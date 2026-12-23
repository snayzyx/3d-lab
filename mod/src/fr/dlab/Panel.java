package fr.dlab;

import com.google.gson.GsonBuilder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.DoubleConsumer;
import java.util.function.IntConsumer;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.Screen;
import org.joml.Quaternionf;
import org.joml.Vector3f;
import org.slf4j.LoggerFactory;

/** The panel that stays on the screen. It is laid out anew in every frame, and remembers what can be clicked where. */
public final class Panel {
	/** From how far a player in survival can hit */
	static final double REACH = 3;
	private static final int WIDE = 158, EDGE = 6, ROW = 12;
	private static final int BACK = 0xE0181C22, SUNK = 0xFF0F1216, RAISED = 0xFF3A4350, HOVER = 0xFF5A6779, TEXT = 0xFFE8ECF2, DIM = 0xFF97A3B2;

	static final class Hitbox {
		float width, height, eyes;
		Hitbox(float width, float height) { this.width = width; this.height = height; eyes = round(height * 0.85f); }
	}
	/** Kept from one game to the next */
	static final class Kept {
		boolean open = true, hitbox = true, around, cubes, pivots, ruler;
		Map<String, Hitbox> hitboxes = new HashMap<>();
	}
	private record Zone(float x, float y, float w, float h, Runnable click, DoubleConsumer slide, IntConsumer wheel) {
		boolean has(double px, double py) { return px >= x && px < x + w && py >= y && py < y + h; }
	}

	static Kept kept = new Kept();
	static boolean open = true;
	/** The bone whose numbers are shown */
	static int selected = -1;

	private static Path file;
	private static boolean changed, fine;
	private static List<Zone> zones = new ArrayList<>();
	private static Zone held;
	private static Stage known;
	private static final List<int[]> tree = new ArrayList<>();
	private static int scroll, rows = 1, glowing = -1;
	private static long hurtUntil, copiedUntil;

	// Only while drawing
	private static GuiGraphicsExtractor to;
	private static Font font;
	private static float zoom = 1;
	/** What the panels cover: left, top, right, bottom */
	private static List<int[]> sheets = new ArrayList<>();
	private static double mouseX, mouseY;
	private static int y;

	static float round(float value) { return Math.round(value * 100) / 100f; }
	static String number(double value) { return String.format(Locale.FRANCE, "%.2f", value).replaceAll(",?0+$", "").replaceAll("^-?$|^-0$", "0"); }
	private static String angle(double value) { return String.format(Locale.FRANCE, "%.1f", value).replaceAll(",0$", "").replaceAll("^-0$", "0") + "°"; }

	static void load(Minecraft game) {
		if (file != null) return;
		file = game.gameDirectory.toPath().resolve("3dlab").resolve("panel.json");
		try {
			Kept read = Files.exists(file) ? new GsonBuilder().create().fromJson(Files.readString(file), Kept.class) : null;
			if (read != null && read.hitboxes != null) kept = read;
		} catch (Exception error) { LoggerFactory.getLogger("3D-Lab").warn("Panel not read", error); }
		open = kept.open;
	}
	static void tick() {
		View view = Show.view;
		if (view != null && view.stage() != known) {
			String before = known != null && selected >= 0 && known.name.equals(view.stage().name) ? known.bones[selected].name : null;
			known = view.stage();
			selected = -1;
			for (int i = 0; i < known.bones.length; i++) if (known.bones[i].name.equals(before)) selected = i;
			tree.clear();
			grow(-1, 0);
			scroll = 0;
			glowing = -1;
		}
		int bright = !open ? -1 : selected;
		if (view != null && bright != glowing) Show.glow(glowing = bright);
		if (!changed) return;
		changed = false;
		kept.open = open;
		try { Files.writeString(file, new GsonBuilder().create().toJson(kept)); } catch (Exception error) { LoggerFactory.getLogger("3D-Lab").warn("Panel not kept", error); }
	}
	private static void grow(int parent, int depth) {
		for (int i = 0; i < known.bones.length; i++) if (known.bones[i].parent == parent) { tree.add(new int[] { i, depth }); grow(i, depth + 1); }
	}
	/** As the model stands at rest, until the user changes it: as wide as its narrower side, as games do for long animals */
	static Hitbox hitbox(Stage stage) { return kept.hitboxes.computeIfAbsent(stage.name, name -> suggest(stage)); }
	private static Hitbox suggest(Stage stage) {
		float[][] box = stage.bounds;
		if (box == null) return new Hitbox(1, 1);
		float width = Math.min(box[1][0] - box[0][0], box[1][2] - box[0][2]) / 16, height = (box[1][1] - Math.min(0, box[0][1])) / 16;
		return new Hitbox(Math.max(0.1f, Math.round(width * 20) / 20f), Math.max(0.1f, Math.round(height * 20) / 20f));
	}

	static void key(String key) {
		View view = Show.view;
		boolean moves = view.stage().animations.length > 0, parts = view.stage().bones.length > 0;
		switch (key) {
			case "H" -> toggleOpen();
			case "LEFT", "RIGHT" -> { if (moves) Show.playNext(key.equals("RIGHT") ? 1 : -1); }
			case "UP", "DOWN" -> { int way = key.equals("UP") ? 1 : -1; if (view.paused()) Show.nudge(way); else Show.speed(way); }
			case "K" -> Show.pause(!view.paused());
			case "R" -> Show.restart();
			case "N" -> Show.night(!view.night());
			case "B" -> { if (parts) { kept.pivots = !kept.pivots; changed = true; } }
			case "J" -> { if (parts) { kept.hitbox = !kept.hitbox; changed = true; } }
			default -> { }
		}
	}
	private static void toggleOpen() { open = !open; changed = true; }
	static void show() { if (!open) toggleOpen(); }
	static void select(int bone) {
		selected = bone;
		for (int i = 0; i < tree.size(); i++) if (tree.get(i)[0] == bone && (i < scroll || i >= scroll + rows)) scroll = Math.max(0, i - rows / 2);
	}
	static void hurt() { hurtUntil = System.currentTimeMillis() + 300; }
	static boolean isHurt() { return System.currentTimeMillis() < hurtUntil; }

	/** Whether there is a model to work on */
	static boolean isReady(Minecraft game) { return game.player != null && Show.view != null && known == Show.view.stage(); }
	/** Above the bag, the chat or the tested GUI, but not above the settings of the game */
	private static boolean goesAbove(Screen screen) { return screen instanceof PauseScreen || !screen.isPauseScreen(); }
	/** Whether there is a cursor to click it with */
	static boolean isUnderMouse(Minecraft game) {
		Screen screen = Versions.screen(game);
		return open && isReady(game) && !game.mouseHandler.isMouseGrabbed() && (screen == null ? !Versions.isBare(game) : goesAbove(screen));
	}

	// The mouse, in the measure of the game
	static boolean covers(double x, double y) {
		double px = x / zoom, py = y / zoom;
		return sheets.stream().anyMatch(sheet -> px >= sheet[0] && px < sheet[2] && py >= sheet[1] && py < sheet[3]);
	}
	static boolean press(double x, double y, boolean shift) {
		fine = shift;
		held = zones.stream().filter(zone -> zone.has(x / zoom, y / zoom) && (zone.click != null || zone.slide != null)).findFirst().orElse(null);
		if (held == null) return false;
		if (held.click != null) held.click.run();
		slide(x);
		return true;
	}
	static boolean slide(double x) {
		if (held == null) return false;
		if (held.slide != null) held.slide.accept(Math.clamp((x / zoom - held.x) / held.w, 0, 1));
		return true;
	}
	static void drop() { held = null; }
	static boolean wheel(double x, double y, int way) {
		for (Zone zone : zones) if (zone.wheel != null && zone.has(x / zoom, y / zoom)) { fine = false; zone.wheel.accept(way); return true; }
		return false;
	}

	/** While playing, over everything else on the screen */
	public static void overlay(GuiGraphicsExtractor to) {
		Minecraft game = Minecraft.getInstance();
		Screen screen = Versions.screen(game);
		if (Versions.isBare(game) || screen != null && goesAbove(screen)) return;
		if (screen == null) atMouse(game, to); else draw(game, to, -1, -1);
	}
	/** Over an open screen, where it can be clicked too */
	public static void above(Screen screen, GuiGraphicsExtractor to) {
		if (!goesAbove(screen)) return;
		to.nextStratum();
		atMouse(Minecraft.getInstance(), to);
	}
	private static void atMouse(Minecraft game, GuiGraphicsExtractor to) {
		boolean free = !game.mouseHandler.isMouseGrabbed();
		double x = free ? game.mouseHandler.getScaledXPos(game.getWindow()) : -1, y = free ? game.mouseHandler.getScaledYPos(game.getWindow()) : -1;
		if (free) slide(x);
		draw(game, to, x, y);
	}
	private static void draw(Minecraft game, GuiGraphicsExtractor on, double x, double y) {
		View view = Show.view;
		if (!open || view == null || known != view.stage()) return;
		// The same size on every screen, whatever the scale of the game: about 360 lines from top to bottom
		int high = game.getWindow().getHeight(), dots = Math.max(1, Math.round(high / 380f));
		zoom = (float) dots * on.guiHeight() / high;
		to = on;
		font = game.font;
		mouseX = x / zoom;
		mouseY = y / zoom;
		zones = new ArrayList<>();
		sheets = new ArrayList<>();
		on.pose().pushMatrix();
		on.pose().scale(zoom, zoom);
		lay(game, view, (int) (on.guiWidth() / zoom) - WIDE - EDGE);
		if (view.stage().bones.length > 0 && (Mouse.open || selected >= 0)) layBones(view, EDGE + 4, (int) (on.guiHeight() / zoom));
		on.pose().popMatrix();
	}

	private static void sheet(int x, int bottom) {
		to.fill(x - 4, EDGE - 2, x + WIDE + 2, bottom, BACK);
		sheets.add(new int[] { x - 4, EDGE - 2, x + WIDE + 2, bottom });
		y = EDGE + 2;
	}
	private static void lay(Minecraft game, View view, int x) {
		Stage stage = view.stage();
		boolean parts = stage.bones.length > 0;
		sheet(x, EDGE + 32 + (stage.animations.length > 0 ? 42 : 0) + (parts ? 14 + 3 * ROW + (kept.hitbox ? 14 + 5 * ROW : 0) + 14 + 4 * ROW : ROW + (stage.gui != null ? ROW : 0)));
		to.fill(x, y, x + 3, y + 8, Lines.PINK);
		say(cut(stage.name, WIDE - 80), x + 7, y, TEXT);
		layMouse(game, x);
		y += 14;
		if (stage.animations.length > 0) layAnimation(view, x);
		if (parts) {
			title("Afficher", x);
			layShown(x);
			if (kept.hitbox) layHitbox(game, view, x);
			title("Modèle", x);
			layModel(view, x);
		} else {
			button(x, y, WIDE - 2, view.night() ? "Remettre le jour" : "Passer la nuit", view.night(), () -> Show.night(!view.night()));
			y += ROW;
			if (stage.gui != null) { button(x, y, WIDE - 2, "Rouvrir la GUI", false, Show::reopen); y += ROW; }
		}
		say("H cacher", x, y + 3, DIM);
		if (parts) right("J hitbox   B pivots", x + WIDE - 2, y + 3, DIM);
	}
	/** How to get the mouse, and how to give it back */
	private static void layMouse(Minecraft game, int x) {
		String label = Mouse.open ? "Alt : jouer" : "Alt : souris";
		int w = font.width(label) + 8;
		to.fill(x + WIDE - 2 - w, y - 2, x + WIDE - 2, y + 9, Mouse.open ? isOver(x + WIDE - 2 - w, y - 2, w, 11) ? HOVER : RAISED : Lines.BLUE);
		middle(label, x + WIDE - 2 - w / 2, y, TEXT);
		if (Mouse.open) zones.add(new Zone(x + WIDE - 2 - w, y - 2, w, 11, () -> Versions.show(game, null), null, null));
	}

	private static void layAnimation(View view, int x) {
		Stage.Animation now = view.playing();
		button(x, y, 12, "<", false, () -> Show.playNext(-1));
		button(x + WIDE - 14, y, 12, ">", false, () -> Show.playNext(1));
		String name = now == null ? "Pose de base" : now.name;
		middle(cut(name, WIDE - 60), x + WIDE / 2, y + 2, TEXT);
		right((view.animation() + 1) + "/" + view.stage().animations.length, x + WIDE - 18, y + 2, DIM);
		y += 14;
		float length = now == null ? 0 : now.length, at = Math.min(view.time(), length);
		int wide = WIDE - 2;
		to.fill(x, y, x + wide, y + 9, SUNK);
		if (length > 0) {
			to.fill(x, y, x + Math.round(wide * at / length), y + 9, Lines.BLUE);
			// A line for every second
			for (int i = 1; i < length; i++) to.fill(x + Math.round(wide * i / length), y + 6, x + Math.round(wide * i / length) + 1, y + 9, 0x80FFFFFF);
			zones.add(new Zone(x, y - 1, wide, 11, null, part -> Show.goTo((float) part * length), way -> Show.nudge(way)));
		}
		middle(String.format(Locale.FRANCE, "%.2f / %.2f s", at, length), x + wide / 2, y + 1, TEXT);
		y += 12;
		int w = 30;
		button(x, y, w, "|<", false, Show::restart);
		button(x + 32, y, 18, "-1", false, () -> Show.nudge(-1));
		button(x + 52, y, 38, view.paused() ? "Lire" : "Pause", view.paused(), () -> Show.pause(!view.paused()));
		button(x + 92, y, 18, "+1", false, () -> Show.nudge(1));
		button(x + 112, y, 44, "×" + number(Show.SPEEDS[view.speed()]), view.speed() != Show.NORMAL, () -> Show.speed(view.speed() == Show.SPEEDS.length - 1 ? -Show.SPEEDS.length : 1));
		zones.add(new Zone(x + 112, y, 44, ROW, null, null, Show::speed));
		y += ROW + 4;
	}

	private static void layShown(int x) {
		int half = WIDE / 2 - 1;
		check(x, y, half, "Hitbox", kept.hitbox, () -> kept.hitbox = !kept.hitbox);
		check(x + half, y, half, "Pivots", kept.pivots, () -> kept.pivots = !kept.pivots);
		y += ROW;
		check(x, y, half, "Cubes", kept.cubes, () -> kept.cubes = !kept.cubes);
		check(x + half, y, half, "Taille réelle", kept.around, () -> kept.around = !kept.around);
		y += ROW;
		check(x, y, WIDE, "Règle, sol et joueur", kept.ruler, () -> kept.ruler = !kept.ruler);
		y += ROW;
	}

	private static void layHitbox(Minecraft game, View view, int x) {
		title("Hitbox", x);
		Hitbox box = hitbox(view.stage());
		step("Largeur", number(box.width), x, way -> { box.width = grown(box.width, way); changed = true; });
		step("Hauteur", number(box.height), x, way -> { box.height = grown(box.height, way); box.eyes = Math.min(box.eyes, box.height); changed = true; });
		step("Yeux", number(box.eyes), x, way -> { box.eyes = Math.min(grown(box.eyes, way), box.height); changed = true; });
		boolean met = Lines.reach < 64, near = Lines.reach <= REACH;
		say(isHurt() ? "Touché !" : !met ? "Vise-la pour voir la portée" : near ? "À portée : " + number(Lines.reach) + " blocs" : "Trop loin : " + number(Lines.reach) + " blocs (3 max)", x, y + 2, isHurt() ? Lines.RED : near ? Lines.GREEN : DIM);
		y += ROW;
		button(x, y, 100, System.currentTimeMillis() < copiedUntil ? "Copié !" : "Copier pour un mod", false, () -> {
			String code = String.format(Locale.ROOT, ".sized(%sF, %sF).eyeHeight(%sF)", plain(box.width), plain(box.height), plain(box.eyes));
			game.keyboardHandler.setClipboard(code);
			copiedUntil = System.currentTimeMillis() + 1500;
		});
		button(x + 102, y, 54, "Auto", false, () -> { kept.hitboxes.put(view.stage().name, suggest(view.stage())); changed = true; });
		y += ROW;
	}
	private static String plain(float value) { return String.valueOf(round(value)); }
	private static float grown(float value, int way) { return Math.clamp(round(value + way * (fine ? 0.01f : 0.05f)), 0.05f, 64); }

	/** On the other side: the chosen bone, and with the mouse all of them */
	private static void layBones(View view, int x, int high) {
		// The chat of the game stays readable below
		int above = EDGE + 18 + (selected >= 0 ? 64 : 0);
		rows = Mouse.open ? Math.clamp((high - 90 - above) / 10, 3, Math.max(3, tree.size())) : 0;
		sheet(x, above + rows * 10 + (Mouse.open ? 4 : -2));
		say(selected >= 0 ? cut(view.stage().nameOf(selected), WIDE - 74) : "Os", x, y, selected >= 0 ? TEXT : DIM);
		boolean all = view.alone() < 0 && view.hidden().isEmpty();
		if (!all) { int w = font.width("Tout montrer") + 6; button(x + WIDE - 2 - w, y - 2, w, "Tout montrer", false, Show::showAll); }
		y += 12;
		if (selected >= 0) layBone(view, x);
		if (!Mouse.open) return;
		int most = Math.max(0, tree.size() - rows);
		scroll = Math.clamp(scroll, 0, most);
		zones.add(new Zone(x, y, WIDE, rows * 10, null, null, way -> scroll = Math.clamp(scroll - way * 2, 0, most)));
		int wide = WIDE - (most > 0 ? 6 : 2);
		for (int i = 0; i < rows && i + scroll < tree.size(); i++, y += 10) {
			int bone = tree.get(i + scroll)[0], in = Math.min(tree.get(i + scroll)[1], 6) * 5;
			boolean shown = view.shows(bone), chosen = bone == selected, over = isOver(x, y, wide, 10);
			if (chosen || over || bone == Sight.bone) to.fill(x, y, x + wide, y + 10, chosen ? 0xFF7A1C68 : bone == Sight.bone ? 0x60FF2BD6 : HOVER);
			say(cut(view.stage().nameOf(bone), wide - in - 18), x + 2 + in, y + 1, shown ? TEXT : 0xFF66707D);
			drawEye(x + wide - 12, y + 2, shown);
			zones.add(new Zone(x + wide - 14, y, 14, 10, () -> Show.hide(bone), null, null));
			zones.add(new Zone(x, y, wide - 14, 10, () -> selected = selected == bone ? -1 : bone, null, null));
		}
		y += Math.max(0, rows - tree.size()) * 10;
		if (most > 0) {
			int span = rows * 10, size = Math.max(8, span * rows / tree.size()), at = y - span + (span - size) * scroll / most;
			to.fill(x + WIDE - 4, y - span, x + WIDE - 2, y, SUNK);
			to.fill(x + WIDE - 4, at, x + WIDE - 2, at + size, DIM);
		}
	}
	/** The numbers of the chosen bone, as the editor has them */
	private static void layBone(View view, int x) {
		Stage stage = view.stage();
		Stage.Bone bone = stage.bones[selected];
		Stage.Pose pose = stage.poseOf(view.animation(), selected, view.time());
		Quaternionf turn = new Quaternionf(pose.turn());
		Vector3f size = new Vector3f(pose.size());
		if (bone.parent >= 0) {
			Stage.Pose holder = stage.poseOf(view.animation(), bone.parent, view.time());
			turn = new Quaternionf(holder.turn()).conjugate().mul(turn);
			size.div(holder.size());
		}
		Vector3f angles = turn.getEulerAnglesZYX(new Vector3f()).mul((float) (180 / Math.PI)), place = pose.place().mul(16);
		say(Sight.bone == selected && Sight.shape >= 0 ? cut("Cube : " + bone.shapes[Sight.shape].name, WIDE - 4) : bone.cubes + (bone.cubes > 1 ? " cubes" : " cube") + (bone.parent < 0 ? "" : cut(", dans " + stage.nameOf(bone.parent), 100)), x, y, DIM);
		y += 11;
		three("Pivot", number(place.x), number(place.y), number(place.z), x);
		three("Rotation", angle(angles.x), angle(angles.y), angle(angles.z), x);
		three("Taille", number(size.x), number(size.y), number(size.z), x);
		boolean only = view.alone() == selected;
		int bone2 = selected;
		button(x, y + 1, 77, view.hidden().get(selected) ? "Montrer" : "Masquer", view.hidden().get(selected), () -> Show.hide(bone2));
		button(x + 79, y + 1, 77, only ? "Avec le reste" : "Voir seul", only, () -> Show.isolate(only ? -1 : bone2));
		y += 16;
	}
	private static void three(String what, String a, String b, String c, int x) {
		say(what, x, y, DIM);
		String[] all = { a, b, c };
		int[] colors = { 0xFFFF7A86, 0xFF8BEA8B, 0xFF7FAEFF };
		for (int i = 0; i < 3; i++) right(all[i], x + 86 + i * 35, y, colors[i]);
		y += 10;
	}

	private static void layModel(View view, int x) {
		step("Tourner", angle(((view.turn() % 360) + 360) % 360), x, way -> Show.turn(way * (fine ? 5 : 45)));
		step("Taille", "×" + number(view.size()), x, way -> Show.resize(Math.clamp(round(view.size() + way * (fine ? 0.05f : 0.25f)), 0.1f, 8)));
		step("Avancer", view.walk() == 0 ? "arrêt" : number(view.walk()) + " bl/s", x, way -> Show.walk(Math.clamp(round(view.walk() + way * (fine ? 0.1f : 0.5f)), 0, 12)));
		button(x, y, 58, "Devant moi", false, Show::bring);
		button(x + 60, y, 58, "Tourniquet", view.spins(), () -> Show.spin(!view.spins()));
		button(x + 120, y, 36, view.night() ? "Jour" : "Nuit", view.night(), () -> Show.night(!view.night()));
		y += ROW + 1;
	}

	// The few things the panel is made of
	private static void title(String text, int x) {
		y += 3;
		say(text, x, y, DIM);
		to.fill(x + font.width(text) + 4, y + 4, x + WIDE - 2, y + 5, RAISED);
		y += 11;
	}
	private static void check(int x, int at, int w, String label, boolean on, Runnable flip) {
		to.fill(x, at + 1, x + 8, at + 9, on ? Lines.BLUE : isOver(x, at, w, ROW) ? HOVER : RAISED);
		if (on) to.fill(x + 2, at + 3, x + 6, at + 7, TEXT);
		say(label, x + 12, at + 1, on ? TEXT : DIM);
		zones.add(new Zone(x, at, w, ROW, () -> { flip.run(); changed = true; }, null, null));
	}
	private static void step(String label, String value, int x, IntConsumer change) {
		say(label, x, y + 2, DIM);
		button(x + 66, y, 14, "-", false, () -> change.accept(-1));
		middle(value, x + 111, y + 2, TEXT);
		button(x + WIDE - 16, y, 14, "+", false, () -> change.accept(1));
		zones.add(new Zone(x, y, WIDE, ROW, null, null, change));
		y += ROW;
	}
	private static void button(int x, int at, int w, String label, boolean on, Runnable click) {
		to.fill(x, at, x + w, at + ROW - 1, on ? Lines.BLUE : isOver(x, at, w, ROW - 1) ? HOVER : RAISED);
		middle(label, x + w / 2, at + 2, TEXT);
		zones.add(new Zone(x, at, w, ROW - 1, click, null, null));
	}
	private static void drawEye(int x, int at, boolean shown) {
		int color = shown ? TEXT : 0xFF66707D;
		to.fill(x + 2, at, x + 7, at + 1, color);
		to.fill(x, at + 2, x + 1, at + 4, color);
		to.fill(x + 1, at + 1, x + 2, at + 2, color);
		to.fill(x + 7, at + 1, x + 8, at + 2, color);
		to.fill(x + 8, at + 2, x + 9, at + 4, color);
		to.fill(x + 1, at + 4, x + 2, at + 5, color);
		to.fill(x + 7, at + 4, x + 8, at + 5, color);
		to.fill(x + 2, at + 5, x + 7, at + 6, color);
		if (shown) to.fill(x + 3, at + 2, x + 6, at + 4, color); else to.fill(x, at + 3, x + 9, at + 4, color);
	}
	private static boolean isOver(int x, int at, int w, int h) { return held == null && mouseX >= x && mouseX < x + w && mouseY >= at && mouseY < at + h; }
	private static String cut(String text, int wide) { return font.width(text) <= wide ? text : font.plainSubstrByWidth(text, wide - 6) + "…"; }
	private static void say(String text, int x, int at, int color) { to.text(font, text, x, at, color, false); }
	private static void middle(String text, int x, int at, int color) { say(text, x - font.width(text) / 2, at, color); }
	private static void right(String text, int x, int at, int color) { say(text, x - font.width(text), at, color); }
}
