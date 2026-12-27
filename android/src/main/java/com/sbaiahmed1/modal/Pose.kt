package com.sbaiahmed1.modal

import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableArray

/**
 * One value of a pose: the opacity, or one entry of the transform. It follows
 * the progress of the animation through its points. A value that does not
 * move has one point.
 */
internal class PoseOp(val code: Int, val input: DoubleArray, val output: DoubleArray) {
  // The interpolation of React Native's Animated. Past its first and its
  // last point a value keeps going at the slope of that segment: an easing
  // such as "ease-out-back" takes the progress past 1.
  fun valueAt(progress: Double): Double {
    val count = input.size
    if (count == 1) {
      return output[0]
    }
    var index = 1
    while (index < count - 1 && input[index] < progress) {
      index += 1
    }
    val inputMin = input[index - 1]
    val inputMax = input[index]
    val outputMin = output[index - 1]
    val outputMax = output[index]
    if (outputMin == outputMax) {
      return outputMin
    }
    if (inputMin == inputMax) {
      return if (progress <= inputMin) outputMin else outputMax
    }
    return outputMin + (outputMax - outputMin) * (progress - inputMin) / (inputMax - inputMin)
  }
}

/** Where the content of a modal is, for any progress of its animation. */
internal class Program(private val ops: List<PoseOp>) {
  val isEmpty: Boolean
    get() = ops.isEmpty()

  fun opacityAt(progress: Double): Double =
    ops.firstOrNull { it.code == OPACITY }?.valueAt(progress) ?: 1.0

  // The props that React Native's own animations give a view: angles are
  // plain numbers, in radians.
  fun poseAt(progress: Double): JavaOnlyMap {
    val transform = ArrayList<JavaOnlyMap>(ops.size)
    var opacity = 1.0
    for (op in ops) {
      val value = op.valueAt(progress)
      if (op.code == OPACITY) {
        opacity = value
      } else {
        transform.add(JavaOnlyMap.of(NAMES[op.code], value))
      }
    }
    val props = JavaOnlyMap()
    props.putDouble("opacity", opacity)
    props.putArray("transform", JavaOnlyArray.from(transform))
    return props
  }

  companion object {
    val NONE = Program(emptyList())

    private const val OPACITY = 0

    // The properties, by the number that JavaScript sends.
    private val NAMES =
      arrayOf(
        "opacity",
        "perspective",
        "rotate",
        "rotateX",
        "rotateY",
        "rotateZ",
        "scale",
        "scaleX",
        "scaleY",
        "skewX",
        "skewY",
        "translateX",
        "translateY",
      )

    // Reads a program: for each value its property, how many points it has,
    // their positions and their values. Gives nothing for a list it cannot
    // read.
    fun parse(numbers: ReadableArray): Program {
      val total = numbers.size()
      val ops = ArrayList<PoseOp>()
      var index = 0
      while (index < total) {
        if (index + 2 > total) {
          return NONE
        }
        val code = numbers.getDouble(index).toInt()
        val count = numbers.getDouble(index + 1).toInt()
        index += 2
        // Written so that a count that is far too large cannot wrap around
        // and pass.
        if (code < 0 || code >= NAMES.size || count < 1 || count > (total - index) / 2) {
          return NONE
        }
        val start = index
        ops.add(
          PoseOp(
            code,
            DoubleArray(count) { point -> numbers.getDouble(start + point) },
            DoubleArray(count) { point -> numbers.getDouble(start + count + point) },
          )
        )
        index += 2 * count
      }
      return Program(ops)
    }
  }
}
