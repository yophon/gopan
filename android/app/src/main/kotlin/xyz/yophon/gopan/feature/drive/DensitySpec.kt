package xyz.yophon.gopan.feature.drive

import androidx.compose.runtime.Immutable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import xyz.yophon.gopan.core.prefs.DriveDensity

/**
 * 文件列表三档密度的成套尺寸:行高、图标 / 缩略图、圆角、留白和名字的字号一起变,不单调某一项。
 * 纯数据(不碰 MaterialTheme),单测直接断言;名字字号用 [largeName] 选 bodyLarge / bodyMedium。
 * 紧凑档的行高也不低于 48dp 的触控下限。
 */
@Immutable
data class DensitySpec(
    /** 一行的最小高度(两行文字:名字 + 大小·时间) */
    val rowMinHeight: Dp,
    /** 图标 / 缩略图方块的边长 */
    val visualSize: Dp,
    /** 方块里类型图标的大小(没有缩略图时) */
    val iconSize: Dp,
    /** 缩略图方块的圆角 */
    val visualCorner: Dp,
    val horizontalPadding: Dp,
    val verticalPadding: Dp,
    /** 图标与文字之间的距离 */
    val gap: Dp,
    /** true = 名字用 bodyLarge,false = bodyMedium */
    val largeName: Boolean,
    /** 网格视图一格的最窄宽度,以及格子之间的间距 */
    val gridMinCell: Dp,
    val gridGap: Dp,
) {
    companion object {
        val Compact = DensitySpec(
            rowMinHeight = 52.dp,
            visualSize = 32.dp,
            iconSize = 20.dp,
            visualCorner = 6.dp,
            horizontalPadding = 12.dp,
            verticalPadding = 4.dp,
            gap = 12.dp,
            largeName = false,
            gridMinCell = 112.dp,
            gridGap = 8.dp,
        )

        val Standard = DensitySpec(
            rowMinHeight = 64.dp,
            visualSize = 40.dp,
            iconSize = 24.dp,
            visualCorner = 8.dp,
            horizontalPadding = 16.dp,
            verticalPadding = 8.dp,
            gap = 14.dp,
            largeName = true,
            gridMinCell = 140.dp,
            gridGap = 12.dp,
        )

        val Comfortable = DensitySpec(
            rowMinHeight = 76.dp,
            visualSize = 52.dp,
            iconSize = 28.dp,
            visualCorner = 10.dp,
            horizontalPadding = 16.dp,
            verticalPadding = 12.dp,
            gap = 16.dp,
            largeName = true,
            gridMinCell = 176.dp,
            gridGap = 14.dp,
        )

        fun of(density: DriveDensity): DensitySpec = when (density) {
            DriveDensity.COMPACT -> Compact
            DriveDensity.STANDARD -> Standard
            DriveDensity.COMFORTABLE -> Comfortable
        }
    }
}
