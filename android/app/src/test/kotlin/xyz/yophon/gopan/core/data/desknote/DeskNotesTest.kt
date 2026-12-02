package xyz.yophon.gopan.core.data.desknote

import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDateTime

class DeskNotesTest {

    private val sample = """
        {
          "title": "ToDo",
          "items": [
            { "text": "买牛奶", "done": false },
            { "text": "交周报", "done": true, "remind": "2026-11-19 09:00", "reminded": true }
          ],
          "style": { "opacity": 0.9, "textColor": "#C9D1D9", "bgColor": "#34424D", "checkboxes": true },
          "future": { "keep": 1 }
        }
    """.trimIndent()

    private fun note() = DeskNotes.parse(sample)!!

    @Test
    fun `认出便签,别的 json 不认`() {
        assertThat(note().title).isEqualTo("ToDo")
        assertThat(note().items.map { it.text }).containsExactly("买牛奶", "交周报").inOrder()
        assertThat(note().bgColor).isEqualTo(0x34424DL)
        assertThat(note().textColor).isEqualTo(0xC9D1D9L)
        assertThat(DeskNotes.parse("""{"a":1}""")).isNull()
        assertThat(DeskNotes.parse("""{"title":"x","items":[{"t":1}]}""")).isNull()
        assertThat(DeskNotes.parse("not json")).isNull()
        assertThat(DeskNotes.isName("a.JSON")).isTrue()
        assertThat(DeskNotes.isName("a.txt")).isFalse()
    }

    @Test
    fun `操作，勾选、改字、清空即删除、添加、改标题`() {
        val n = note()
        assertThat(DeskNotes.apply(n, DeskNoteOp.Toggle(0, "买牛奶", true))!!.items[0].done).isTrue()
        assertThat(n.items[0].done).isFalse()
        assertThat(DeskNotes.apply(n, DeskNoteOp.Edit(0, "买牛奶", " 买酸奶 "))!!.items[0].text).isEqualTo("买酸奶")
        assertThat(DeskNotes.apply(n, DeskNoteOp.Edit(0, "买牛奶", "  "))!!.items).hasSize(1)
        assertThat(DeskNotes.apply(n, DeskNoteOp.Add(" 第三条 "))!!.items.last().text).isEqualTo("第三条")
        assertThat(DeskNotes.apply(n, DeskNoteOp.Title("周\n计划"))!!.title).isEqualTo("周 计划")
        assertThat(DeskNotes.apply(n, DeskNoteOp.Title(" "))!!.title).isEqualTo("ToDo")
        // 那一条已经不在了
        assertThat(DeskNotes.apply(n, DeskNoteOp.Remove(0, "不在了"))).isNull()
    }

    @Test
    fun `条目挪了位置，按文字找回同一条`() {
        val moved = DeskNotes.apply(note(), DeskNoteOp.Add("新加的"))!!.let { n ->
            val items = (n.raw["items"] as JsonArray).toMutableList()
            items.add(0, items.removeAt(items.size - 1))
            DeskNote(JsonObject(n.raw + ("items" to JsonArray(items))))
        }
        val r = DeskNotes.apply(moved, DeskNoteOp.Toggle(0, "买牛奶", true))!!
        assertThat(r.items.map { it.text to it.done }).containsExactly("新加的" to false, "买牛奶" to true, "交周报" to true).inOrder()
    }

    @Test
    fun `写回保留不认识的字段和条目上的其他字段`() {
        val r = DeskNotes.apply(note(), DeskNoteOp.Toggle(1, "交周报", false))!!
        val back = Json.parseToJsonElement(DeskNotes.serialize(r)) as JsonObject
        assertThat(back["future"].toString()).isEqualTo("""{"keep":1}""")
        val item = (back["items"] as JsonArray)[1] as JsonObject
        assertThat((item["remind"] as JsonPrimitive).content).isEqualTo("2026-11-19 09:00")
        assertThat((item["done"] as JsonPrimitive).content).isEqualTo("false")
    }

    @Test
    fun `提醒的说法和桌面端一致`() {
        val now = LocalDateTime.of(2026, 11, 19, 10, 0)
        assertThat(DeskNotes.formatRemind("2026-11-19 15:00", now)).isEqualTo("15:00")
        assertThat(DeskNotes.formatRemind("2026-11-20 09:05", now)).isEqualTo("明天 09:05")
        assertThat(DeskNotes.formatRemind("2026-12-01 08:00", now)).isEqualTo("12月1日 08:00")
        assertThat(DeskNotes.formatRemind("2027-01-02 08:00", now)).isEqualTo("2027-1-2 08:00")
        assertThat(DeskNotes.formatRemind(null, now)).isEmpty()
        assertThat(note().items[1].due).isFalse() // 已完成的不算过期
    }

    @Test
    fun `切出链接,去掉结尾标点`() {
        val text = "看一下 https://example.com/a?b=1。然后 www.example.org, 好"
        assertThat(DeskNotes.links(text).map { it.third }).containsExactly("https://example.com/a?b=1", "http://www.example.org").inOrder()
        val (s, e, _) = DeskNotes.links(text)[0]
        assertThat(text.substring(s, e)).isEqualTo("https://example.com/a?b=1")
    }

    /** 假的服务器:sha256 用版本号代替;base 对不上就报冲突 */
    private class FakeRemote(initial: DeskNote) {
        var content = DeskNotes.serialize(initial)
        var version = 1
        val conflict = IllegalStateException("EDIT_CONFLICT")
        val note: DeskNote get() = DeskNotes.parse(content)!!
        fun edit(op: DeskNoteOp) {
            content = DeskNotes.serialize(DeskNotes.apply(note, op)!!)
            version++
        }
        val sync = DeskNoteSync(
            read = { content to "v$version" },
            write = { c, b ->
                if (b != "v$version") throw conflict
                content = c
                version++
                "v$version"
            },
            isConflict = { it === conflict },
        )
    }

    @Test
    fun `一步步存,后一步基于前一步`() = runBlocking<Unit> {
        val r = FakeRemote(note())
        r.sync.load()
        assertThat(r.sync.persist(DeskNoteOp.Add("第三条"))).isEqualTo(DeskNoteSaveResult.Saved)
        assertThat(r.sync.persist(DeskNoteOp.Toggle(2, "第三条", true))).isEqualTo(DeskNoteSaveResult.Saved)
        assertThat(r.note.items.map { it.text to it.done }).containsExactly("买牛奶" to false, "交周报" to true, "第三条" to true).inOrder()
    }

    @Test
    fun `桌面端中途加了一条，重放这一步,不盖掉桌面端的改动`() = runBlocking<Unit> {
        val r = FakeRemote(note())
        r.sync.load()
        r.edit(DeskNoteOp.Add("桌面端加的"))
        assertThat(r.sync.persist(DeskNoteOp.Toggle(0, "买牛奶", true))).isEqualTo(DeskNoteSaveResult.Saved)
        assertThat(r.note.items.map { it.text to it.done }).containsExactly("买牛奶" to true, "交周报" to true, "桌面端加的" to false).inOrder()
        assertThat(r.sync.server!!.items).hasSize(3)
    }

    @Test
    fun `那一条在桌面端被删了，放弃这一步`() = runBlocking<Unit> {
        val r = FakeRemote(note())
        r.sync.load()
        r.edit(DeskNoteOp.Remove(0, "买牛奶"))
        assertThat(r.sync.persist(DeskNoteOp.Edit(0, "买牛奶", "买酸奶"))).isEqualTo(DeskNoteSaveResult.Gone)
        assertThat(r.note.items.map { it.text }).containsExactly("交周报")
    }

    @Test
    fun `设提醒和移除提醒 其余字段原样`() {
        val note = DeskNotes.parse("""{"title":"T","items":[{"text":"a","done":true,"remind":"2026-11-19 09:00","reminded":true,"keep":1}]}""")!!
        val set = DeskNotes.apply(note, DeskNoteOp.Remind(0, "a", "2026-11-20 08:30", "weekly"))!!
        val it = set.items[0]
        assertEquals("2026-11-20 08:30", it.remind)
        assertEquals(false, it.reminded)
        assertEquals("weekly", it.repeat)
        assertEquals("1", set.raw["items"]!!.toString().substringAfter("\"keep\":").take(1))
        val removed = DeskNotes.apply(set, DeskNoteOp.Remind(0, "a", null, null))!!
        assertEquals(null, removed.items[0].remind)
        assertEquals(null, removed.items[0].repeat)
        assertEquals(false, removed.raw["items"]!!.toString().contains("reminded"))
    }

    @Test
    fun `重复的写规律 不算到点`() {
        val now = java.time.LocalDateTime.of(2026, 11, 19, 8, 0)
        assertEquals("每天 09:00", DeskNotes.formatRemind("2026-11-19 09:00", now, "daily"))
        assertEquals("工作日 09:00", DeskNotes.formatRemind("2026-11-19 09:00", now, "weekdays"))
        assertEquals("每周四 09:00", DeskNotes.formatRemind("2026-11-19 09:00", now, "weekly"))
        assertEquals(false, DeskNoteItem("x", false, "2026-11-19 09:00", true, "daily").due)
        assertEquals(true, DeskNoteItem("x", false, "2026-11-19 09:00", true).due)
    }

    // ---- doc/39 八:排序、外观、图片、撤销、新建 ----

    @Test
    fun `挪位置 原位置对不上时按文字找`() {
        val n = DeskNotes.apply(note(), DeskNoteOp.Move(1, "交周报", 0))!!
        assertThat(n.items.map { it.text }).containsExactly("交周报", "买牛奶").inOrder()
        val m = DeskNotes.apply(n, DeskNoteOp.Move(0, "买牛奶", 5))!!
        assertThat(m.items.map { it.text }).containsExactly("交周报", "买牛奶").inOrder()
    }

    @Test
    fun `改外观只动给了的几项 撤销时没设过的去掉`() {
        val n = DeskNotes.apply(note(), DeskNoteOp.Style(mapOf("bgColor" to JsonPrimitive("#112233"), "fontSize" to JsonPrimitive(18))))!!
        assertThat(n.bgColor).isEqualTo(0x112233L)
        assertThat(n.fontSize).isEqualTo(18.0)
        assertThat(n.raw["future"]).isNotNull()
        assertThat((n.style!!["opacity"] as JsonPrimitive).content).isEqualTo("0.9")
        val op = DeskNoteOp.Style(mapOf("fontWeight" to JsonPrimitive(700)))
        val back = DeskNotes.invert(note(), op)!!
        assertThat(DeskNotes.apply(DeskNotes.apply(note(), op)!!, back)!!.raw).isEqualTo(note().raw)
    }

    @Test
    fun `图片条目 文字可以为空 清空说明不删图 按图认`() {
        val n = DeskNotes.apply(note(), DeskNoteOp.Add("", "0123456789abcdef.png"))!!
        assertThat(n.items.last().image).isEqualTo("0123456789abcdef.png")
        assertThat(DeskNotes.parse(DeskNotes.serialize(n))).isNotNull()
        val e = DeskNotes.apply(n, DeskNoteOp.Edit(2, "", "收据", "0123456789abcdef.png"))!!
        assertThat(e.items[2].text).isEqualTo("收据")
        val c = DeskNotes.apply(e, DeskNoteOp.Edit(2, "收据", " ", "0123456789abcdef.png"))!!
        assertThat(c.items).hasSize(3)
        assertThat(c.items[2].text).isEmpty()
        val two = DeskNotes.apply(n, DeskNoteOp.Add("", "ffffffffffffffff.jpg"))!!
        val r = DeskNotes.apply(two, DeskNoteOp.Remove(0, "", "ffffffffffffffff.jpg"))!!
        assertThat(r.items.map { it.image ?: it.text }).containsExactly("买牛奶", "交周报", "0123456789abcdef.png").inOrder()
    }

    @Test
    fun `每一步都能撤回原样`() {
        val base = DeskNotes.apply(note(), DeskNoteOp.Add("", "0123456789abcdef.png"))!!
        val ops = listOf(
            DeskNoteOp.Toggle(0, "买牛奶", true),
            DeskNoteOp.Edit(0, "买牛奶", "买酸奶"),
            DeskNoteOp.Edit(0, "买牛奶", ""),
            DeskNoteOp.Remove(1, "交周报"),
            DeskNoteOp.Add("新的"),
            DeskNoteOp.Insert(1, listOf(JsonObject(mapOf("text" to JsonPrimitive("插进来"), "done" to JsonPrimitive(true))))),
            DeskNoteOp.Move(0, "买牛奶", 2),
            DeskNoteOp.Title("改了"),
            DeskNoteOp.Remind(0, "买牛奶", "2026-12-01 09:00", "daily"),
            DeskNoteOp.Remind(1, "交周报", null, null),
            DeskNoteOp.Style(mapOf("checkboxes" to JsonPrimitive(false), "textColor" to JsonPrimitive("#FFFFFF"))),
            DeskNoteOp.Edit(2, "", "说明", "0123456789abcdef.png"),
        )
        for (op in ops) {
            val back = DeskNotes.invert(base, op)
            assertThat(back).isNotNull()
            val restored = DeskNotes.apply(DeskNotes.apply(base, op)!!, back!!)!!
            assertEquals("$op", Json.parseToJsonElement(DeskNotes.serialize(base)), Json.parseToJsonElement(DeskNotes.serialize(restored)))
        }
    }

    @Test
    fun `撤销栈 撤销再重做 新的一步清空重做`() {
        val u = DeskNoteUndo()
        var n = note()
        val op = DeskNoteOp.Remove(0, "买牛奶")
        u.record(n, op)
        n = DeskNotes.apply(n, op)!!
        assertThat(u.canUndo).isTrue()
        val undo = u.popUndo(n)!!
        n = DeskNotes.apply(n, undo)!!
        assertThat(n.items.map { it.text }).containsExactly("买牛奶", "交周报").inOrder()
        assertThat(u.canRedo).isTrue()
        val redo = u.popRedo(n)!!
        n = DeskNotes.apply(n, redo)!!
        assertThat(n.items.map { it.text }).containsExactly("交周报")
        u.popUndo(n)!!.let { n = DeskNotes.apply(n, it)!! }
        u.record(n, DeskNoteOp.Title("x"))
        assertThat(u.canRedo).isFalse()
    }

    @Test
    fun `新便签 id 规则和外观 搜索 图片文件名`() {
        val id = DeskNotes.newId(LocalDateTime.of(2026, 11, 30, 9, 5, 7), kotlin.random.Random(1))
        assertThat(id).matches("20261130-090507-[0-9a-f]{6}")
        val n = DeskNotes.newNote("新便签", note())
        assertThat(n.items).isEmpty()
        assertThat(n.textColor).isEqualTo(0xC9D1D9L)
        assertThat(DeskNotes.newNote().checkboxes).isTrue()
        assertThat(DeskNotes.matches(note(), "周报")).isTrue()
        assertThat(DeskNotes.matches(note(), "todo")).isTrue()
        assertThat(DeskNotes.matches(note(), "没有")).isFalse()
        assertThat(DeskNotes.imageName("ABCDEF0123456789FFFF", "image/jpeg")).isEqualTo("abcdef0123456789.jpg")
        assertThat(DeskNotes.colorString(0xd2e6f8)).isEqualTo("#D2E6F8")
    }

    // ---------- 子项与便签链接(doc/39 九),和网页端 desknote.test.ts 同一组用例 ----------

    private fun tree() = DeskNotes.parse(
        """{"title":"树","items":[{"text":"父A","done":false},{"text":"子A1","done":false,"level":1},""" +
            """{"text":"子A2","done":true,"level":1},{"text":"兄B","done":false}],"style":{"checkboxes":true}}""",
    )!!

    private fun lv(n: DeskNote) = n.items.joinToString(",") { "${it.text}:${it.level}" }

    private fun json(n: DeskNote) = Json.parseToJsonElement(DeskNotes.serialize(n))

    /** 做一步再撤销,要回到原样 */
    private fun roundTrip(n: DeskNote, op: DeskNoteOp): DeskNote {
        val after = DeskNotes.apply(n, op)!!
        val back = DeskNotes.invert(n, op)
        assertThat(back).isNotNull()
        assertEquals("$op", json(n), json(DeskNotes.apply(after, back!!)!!))
        return after
    }

    @Test
    fun `读进来时理顺层级 没子项的 fold 去掉 链接 id 不像样就去掉`() {
        val n = DeskNotes.parse(
            """{"title":"t","items":[{"text":"a","level":2,"fold":true},{"text":"b","level":2},""" +
                """{"text":"c","level":9,"note":"../x"},{"text":"d","level":0,"fold":false,"note":"20261202-090000-aaaaaa"}]}""",
        )!!
        assertThat(lv(n)).isEqualTo("a:0,b:1,c:2,d:0")
        assertThat(n.items[0].fold).isTrue()
        val raw = (n.raw["items"] as JsonArray).map { it as JsonObject }
        assertThat(raw[3].keys).containsNoneOf("fold", "level")
        assertThat(raw[2].keys).doesNotContain("note")
        assertThat(n.items[3].note).isEqualTo("20261202-090000-aaaaaa")
    }

    @Test
    fun `子项范围 收起后显示哪几条 角标`() {
        val n = tree()
        assertThat(DeskNotes.subtreeEnd(n.items, 0)).isEqualTo(3)
        assertThat(DeskNotes.subtreeEnd(n.items, 1)).isEqualTo(2)
        val f = roundTrip(n, DeskNoteOp.Fold(0, "父A", true))
        assertThat(DeskNotes.visible(f.items)).containsExactly(0, 3).inOrder()
        assertThat(DeskNotes.foldBadge(f.items, 0, true)).isEqualTo("1/2" to false)
        assertThat(DeskNotes.foldBadge(f.items, 0, false)?.first).isEqualTo("+2")
        assertThat(DeskNotes.apply(n, DeskNoteOp.Fold(3, "兄B", true))!!.items[3].fold).isFalse()
    }

    @Test
    fun `勾父项连子项 删父项连子项 清空文字也是 都能撤销`() {
        val n = tree()
        val t = roundTrip(n, DeskNoteOp.Toggle(0, "父A", true))
        assertThat(t.items.map { it.done }).containsExactly(true, true, true, false).inOrder()
        assertThat(lv(roundTrip(n, DeskNoteOp.Remove(0, "父A")))).isEqualTo("兄B:0")
        assertThat(lv(roundTrip(n, DeskNoteOp.Edit(0, "父A", " ")))).isEqualTo("兄B:0")
    }

    @Test
    fun `缩进 取消缩进连子项 取消缩进后同级的后一条成了子项 撤销照样回来`() {
        val n = tree()
        assertThat(DeskNotes.canShift(n.items, 1, 1)).isFalse()
        assertThat(DeskNotes.canShift(n.items, 0, -1)).isFalse()
        assertThat(lv(roundTrip(n, DeskNoteOp.Shift(2, "子A2", 1)))).isEqualTo("父A:0,子A1:1,子A2:2,兄B:0")
        assertThat(lv(roundTrip(n, DeskNoteOp.Shift(1, "子A1", -1)))).isEqualTo("父A:0,子A1:0,子A2:1,兄B:0")
        val folded = DeskNotes.apply(n, DeskNoteOp.Fold(0, "父A", true))!!
        val c = DeskNotes.apply(folded, DeskNoteOp.Shift(3, "兄B", 1))!!
        assertThat(lv(c)).isEqualTo("父A:0,子A1:1,子A2:1,兄B:1")
        assertThat(c.items[0].fold).isFalse()
        val no = DeskNoteOp.Shift(1, "子A1", 1)
        assertEquals(json(n), json(DeskNotes.apply(n, no)!!))
        assertThat(DeskNotes.invert(n, no)).isNull()
    }

    @Test
    fun `挪动连子项 不抢后面那条当子项 能改层级 撤销回原处`() {
        val n = tree()
        assertThat(lv(roundTrip(n, DeskNoteOp.Move(3, "兄B", 0)))).isEqualTo("兄B:0,父A:0,子A1:1,子A2:1")
        assertThat(lv(roundTrip(n, DeskNoteOp.Move(0, "父A", 1)))).isEqualTo("兄B:0,父A:0,子A1:1,子A2:1")
        assertThat(DeskNotes.moveLevel(n.items, 3, 1, 0)).isEqualTo(1)
        assertThat(lv(roundTrip(n, DeskNoteOp.Move(3, "兄B", 1, level = 0)))).isEqualTo("父A:0,兄B:1,子A1:1,子A2:1")
        val d = roundTrip(n, DeskNoteOp.Move(0, "父A", 1, level = 1))
        assertThat(lv(d)).isEqualTo("兄B:0,父A:1,子A1:2,子A2:2")
        assertThat(DeskNotes.moveLevel(d.items, 1, 1, 2)).isEqualTo(1)
        // 三层的一块放不下的位置:拖动时跳过;真放了会压平,撤销照原样放回
        val m = DeskNotes.apply(DeskNotes.apply(n, DeskNoteOp.Shift(2, "子A2", 1))!!, DeskNoteOp.Add("兄B的子项", level = 1))!!
        assertThat(lv(m)).isEqualTo("父A:0,子A1:1,子A2:2,兄B:0,兄B的子项:1")
        assertThat(DeskNotes.moveFits(m.items, 0, 1)).isFalse()
        assertThat(DeskNotes.moveFits(m.items, 0, 2)).isTrue()
        assertThat(lv(roundTrip(m, DeskNoteOp.Move(0, "父A", 1)))).isEqualTo("兄B:0,父A:1,子A1:2,子A2:2,兄B的子项:1")
    }

    @Test
    fun `末尾加子项 添加子项加在子项最后 最深一级不能再加`() {
        val n = tree()
        assertThat(lv(DeskNotes.apply(n, DeskNoteOp.Add("兄B的子项", level = 2))!!)).endsWith("兄B:0,兄B的子项:1")
        val folded = DeskNotes.apply(n, DeskNoteOp.Fold(0, "父A", true))!!
        val a = DeskNotes.apply(folded, DeskNoteOp.Child(0, "父A", " 子A3 "))!!
        assertThat(lv(a)).isEqualTo("父A:0,子A1:1,子A2:1,子A3:1,兄B:0")
        assertThat(a.items[0].fold).isFalse()
        assertThat(lv(DeskNotes.apply(a, DeskNotes.invert(folded, DeskNoteOp.Child(0, "父A", "子A3"))!!)!!)).isEqualTo(lv(n))
        val deep = DeskNotes.apply(n, DeskNoteOp.Shift(2, "子A2", 1))!!
        val op = DeskNoteOp.Child(2, "子A2", "太深")
        assertEquals(json(deep), json(DeskNotes.apply(deep, op)!!))
        assertThat(DeskNotes.invert(deep, op)).isNull()
    }

    @Test
    fun `链接 加一条 按 id 认 取消链接留下文字 都能撤销`() {
        val n = tree()
        val a = roundTrip(n, DeskNoteOp.Add("购物", note = "20261202-090100-bbbbbb"))
        assertThat(a.items[4].note).isEqualTo("20261202-090100-bbbbbb")
        val two = DeskNotes.apply(a, DeskNoteOp.Add("购物", note = "20261202-090200-cccccc"))!!
        val t = DeskNotes.apply(two, DeskNoteOp.Toggle(9, "购物", true, note = "20261202-090200-cccccc"))!!
        assertThat(t.items.map { it.done }).containsExactly(false, false, true, false, false, true).inOrder()
        val img = DeskNotes.apply(n, DeskNoteOp.Add("图", "0123456789abcdef.png"))!!
        val l = roundTrip(img, DeskNoteOp.Link(4, "图", "20261202-090100-bbbbbb", "购物", image = "0123456789abcdef.png", clearImage = true))
        assertThat(l.items[4].copy()).isEqualTo(DeskNoteItem("购物", false, null, false, note = "20261202-090100-bbbbbb"))
        val u = roundTrip(l, DeskNoteOp.Link(4, "购物", null, "购物清单", note = "20261202-090100-bbbbbb"))
        assertThat(u.items[4]).isEqualTo(DeskNoteItem("购物清单", false, null, false))
        assertThat(DeskNotes.apply(n, DeskNoteOp.Add("x", note = "../../etc"))!!.items[4].note).isNull()
    }

    @Test
    fun `转成便签 标题是第一行 子项升到顶层 原处换成链接 撤销回来`() {
        val n = DeskNotes.apply(tree(), DeskNoteOp.Shift(2, "子A2", 1))!!
        val (title, kids) = DeskNotes.convertParts(n, 0)!!
        assertThat(title).isEqualTo("父A")
        assertThat(DeskNotes.newNote(title, n, kids).items.map { "${it.text}:${it.level}" }).containsExactly("子A1:0", "子A2:1").inOrder()
        val c = roundTrip(n, DeskNotes.convertOp(n, 0, "20261202-100000-dddddd", title)!!)
        assertThat(lv(c)).isEqualTo("父A:0,兄B:0")
        assertThat(c.items[0].note).isEqualTo("20261202-100000-dddddd")
        assertThat(DeskNotes.convertParts(c, 0)).isNull()
    }

    @Test
    fun `写回 level 0 和 fold false 不写 不认识的字段留着`() {
        val n = DeskNotes.parse("""{"title":"t","items":[{"text":"a","color":"red"},{"text":"b","level":1,"x":1}],"tags":["y"]}""")!!
        val r = DeskNotes.apply(n, DeskNoteOp.Shift(1, "b", -1))!!
        assertEquals(
            Json.parseToJsonElement("""{"title":"t","items":[{"text":"a","color":"red"},{"text":"b","x":1}],"tags":["y"]}"""),
            json(r),
        )
    }
}
