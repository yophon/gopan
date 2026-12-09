package xyz.yophon.gopan.feature.preview

import com.google.common.truth.Truth.assertThat
import org.junit.Test

class RecognizedTextTest {
    @Test
    fun splitsDescriptionAndBody() {
        assertThat(splitRecognized("一张发票的照片\n发票号码 88886666\n金额 128.00 元"))
            .isEqualTo("一张发票的照片" to "发票号码 88886666\n金额 128.00 元")
        // 只有一行(3.32.0 那批换行被折掉的,或者图里没字):原样当原文,不说没有字
        assertThat(splitRecognized("一个健身App的界面 16:43 Workout")).isEqualTo("" to "一个健身App的界面 16:43 Workout")
        assertThat(splitRecognized("")).isEqualTo("" to "")
        // Windows 换行和首尾空白
        assertThat(splitRecognized(" 截图 \r\n\r\n报错:连接超时\r\n")).isEqualTo("截图" to "报错:连接超时")
    }
}
